import { Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TripReplanJob } from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../common/api-error';
import { TripsService } from './trips.service';
import { TripPreparationService } from './trip-preparation.service';

interface Entry {
  ownerId: string;
  request: string;
  job: TripReplanJob;
  controller: AbortController;
}
const active = (job: TripReplanJob) => ['queued', 'running', 'saving'].includes(job.status);

@Injectable()
export class TripReplanJobsService implements OnModuleDestroy {
  private readonly entries = new Map<string, Entry>();
  private readonly tasks = new Set<Promise<void>>();
  constructor(
    private readonly trips: TripsService,
    @Optional() private readonly preparation?: TripPreparationService,
  ) {}
  async start(
    ownerId: string,
    tripId: string,
    expectedRevision: number,
    placeIds?: string[],
    refine = false,
    prepareOnly = false,
  ) {
    const trip = await this.trips.get(ownerId, tripId);
    if (trip.revision !== expectedRevision)
      throw new ApiError('REVISION_CONFLICT', '行程已更新，请重新读取后再规划', 409);
    if (trip.status !== 'planned') throw new ApiError('INVALID_SCHEDULE', '请先完成行程创建', 422);
    for (const [id, entry] of this.entries)
      if (!active(entry.job) && Date.now() - Date.parse(entry.job.updatedAt) > 15 * 60000)
        this.entries.delete(id);
    const request = JSON.stringify([expectedRevision, placeIds, refine, prepareOnly]);
    const existing = [...this.entries.values()].find(
      (entry) =>
        entry.ownerId === ownerId &&
        entry.job.tripId === tripId &&
        active(entry.job) &&
        (entry.request === request || !prepareOnly || entry.job.purpose !== 'prepare'),
    );
    if (existing) {
      if (existing.request === request) return structuredClone(existing.job);
      throw new ApiError('REPLAN_IN_PROGRESS', '这份行程正在更新，请先完成或取消当前任务', 409);
    }
    if ([...this.entries.values()].filter((entry) => active(entry.job)).length >= 8)
      throw new ApiError('REPLAN_BUSY', '当前更新任务较多，请稍后再试', 429);
    if (this.entries.size >= 128) {
      const oldest = [...this.entries.entries()].find(([, entry]) => !active(entry.job));
      if (oldest) this.entries.delete(oldest[0]);
    }
    const now = new Date().toISOString();
    const job: TripReplanJob = {
      id: randomUUID(),
      tripId,
      status: 'queued',
      phase: 'routing',
      checkedRoutes: 0,
      fetchedRoutes: 0,
      startedAt: now,
      updatedAt: now,
      requestedPlaceIds: placeIds ? [...placeIds] : trip.planningInput?.selectedPlaceIds,
      purpose: prepareOnly ? 'prepare' : 'apply',
    };
    const entry: Entry = { job, ownerId, request, controller: new AbortController() };
    this.entries.set(job.id, entry);
    const task = this.run(entry, expectedRevision, placeIds, refine, prepareOnly);
    this.tasks.add(task);
    void task.finally(() => this.tasks.delete(task));
    return structuredClone(job);
  }
  private async run(
    entry: Entry,
    expectedRevision: number,
    placeIds: string[] | undefined,
    refine: boolean,
    prepareOnly: boolean,
  ) {
    const { job, controller, ownerId } = entry;
    job.status = 'running';
    try {
      if (prepareOnly) {
        job.verifiedPlan = await this.preparation!.prepare(
          ownerId,
          job.tripId,
          expectedRevision,
          placeIds,
          {
            signal: controller.signal,
            refine,
            onProgress: (value) => {
              if (active(job)) {
                job.phase = value.phase;
                job.checkedRoutes = value.checkedRoutes;
                job.fetchedRoutes = value.fetchedRoutes;
                job.updatedAt = new Date().toISOString();
              }
            },
          },
        );
        controller.signal.throwIfAborted();
        job.status = 'completed';
        return;
      }
      const result = await this.trips.replan(ownerId, job.tripId, expectedRevision, placeIds, {
        signal: controller.signal,
        refine,
        onProgress: (value) => {
          if (!active(job)) return;
          if (value.phase === 'routing') {
            job.checkedRoutes = value.checkedRoutes;
            job.fetchedRoutes = value.fetchedRoutes;
          }
          job.phase = value.phase;
          job.updatedAt = new Date().toISOString();
        },
        onCommitting: () => {
          controller.signal.throwIfAborted();
          job.status = 'saving';
          job.phase = 'saving';
        },
      });
      job.status = 'completed';
      job.result = result;
    } catch (error) {
      if (controller.signal.aborted) job.status = 'cancelled';
      else {
        job.status = 'failed';
        job.error =
          error instanceof ApiError
            ? { code: error.code, message: error.message, details: error.details }
            : { code: 'REPLAN_FAILED', message: '更新未完成，请重试；原行程已保留' };
      }
    } finally {
      job.updatedAt = new Date().toISOString();
    }
  }
  private owned(ownerId: string, tripId: string, id: string) {
    const entry = this.entries.get(id);
    if (!entry || entry.ownerId !== ownerId || entry.job.tripId !== tripId)
      throw new ApiError('NOT_FOUND', '更新任务不存在或已失效，请刷新行程', 404);
    return entry;
  }
  get(ownerId: string, tripId: string, id: string) {
    return structuredClone(this.owned(ownerId, tripId, id).job);
  }
  cancel(ownerId: string, tripId: string, id: string) {
    const entry = this.owned(ownerId, tripId, id);
    if (entry.job.status === 'saving')
      throw new ApiError('REPLAN_SAVING', '新安排正在保存，请稍候查看结果', 409);
    if (active(entry.job)) {
      entry.controller.abort(new ApiError('REPLAN_CANCELLED', '更新已取消', 409));
      entry.job.status = 'cancelled';
      entry.job.updatedAt = new Date().toISOString();
    }
    return structuredClone(entry.job);
  }
  async onModuleDestroy() {
    for (const entry of this.entries.values())
      if (active(entry.job) && entry.job.status !== 'saving') entry.controller.abort();
    await Promise.allSettled(this.tasks);
  }
}
