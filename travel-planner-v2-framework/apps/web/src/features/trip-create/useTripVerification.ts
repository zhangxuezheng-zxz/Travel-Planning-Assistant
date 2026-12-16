import { useEffect, useRef, useState } from 'react';
import type { Trip, TripReplanJob, VerifiedTripPlan } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import { tripErrorMessage } from './trip-errors';

export const selectionKey = (ids: string[]) => JSON.stringify([...ids].sort());
const active = (job: TripReplanJob) => ['queued', 'running'].includes(job.status);

/** Preparation never saves an itinerary. Only an explicit apply commits a verified snapshot. */
export function useTripVerification(
  trip: Trip,
  api: TripDraftApi,
  contextKey: string,
  placeIds = trip.planningInput.selectedPlaceIds,
) {
  const idsKey = selectionKey(placeIds);
  const inputKey = JSON.stringify([trip.id, trip.revision, contextKey, idsKey]);
  const [retry, setRetry] = useState(0);
  const [job, setJob] = useState<TripReplanJob | null>(null);
  const [receipt, setReceipt] = useState<{ key: string; value: VerifiedTripPlan } | null>(null);
  const [issue, setIssue] = useState('');
  const [preparing, setPreparing] = useState(true);
  const [applying, setApplying] = useState(false);
  const committing = useRef(false);
  const currentKey = useRef(inputKey);
  currentKey.current = inputKey;
  const applied = useRef<string | null>(null);
  const refine = useRef(false);
  useEffect(() => {
    if (idsKey === '[]') {
      setPreparing(false);
      setJob(null);
      setReceipt(null);
      setIssue('请至少保留一个景点，再核实路线');
      return;
    }
    if (applied.current === inputKey) {
      setPreparing(false);
      setJob(null);
      setReceipt(null);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let owned: TripReplanJob | null = null;
    setReceipt(null);
    setJob(null);
    setIssue('');
    setPreparing(true);
    async function poll(value: TripReplanJob) {
      if (controller.signal.aborted) return;
      owned = value;
      setJob(value);
      if (active(value)) {
        timer = setTimeout(() => {
          void api.getReplanJob(trip.id, value.id, controller.signal).then(poll).catch(fail);
        }, 500);
      } else {
        setPreparing(false);
        if (value.status === 'completed' && value.verifiedPlan) {
          setReceipt({ key: inputKey, value: value.verifiedPlan });
          timer = setTimeout(
            () => setRetry((n) => n + 1),
            Math.max(100, Date.parse(value.verifiedPlan.validUntil) - Date.now() - 1500),
          );
        } else setIssue(value.error?.message ?? '核实未完成，请重试；原行程已保留');
      }
    }
    function fail(error: unknown) {
      if (!controller.signal.aborted) {
        setPreparing(false);
        setIssue(tripErrorMessage(error));
      }
    }
    timer = setTimeout(() => {
      const compareMore = refine.current;
      refine.current = false;
      void api
        .prepareTrip(trip.id, trip.revision, JSON.parse(idsKey), compareMore, controller.signal)
        .then((value) => {
          if (controller.signal.aborted) {
            if (active(value)) void api.cancelReplanJob(trip.id, value.id).catch(() => {});
            return;
          }
          return poll(value);
        })
        .catch(fail);
    }, 500);
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (owned && active(owned)) void api.cancelReplanJob(trip.id, owned.id).catch(() => {});
    };
  }, [api, trip.id, trip.revision, inputKey, idsKey, retry]);
  const ready =
    receipt?.key === inputKey && Date.parse(receipt.value.validUntil) > Date.now() + 1000;
  async function apply() {
    if (committing.current) throw new Error('正在保存，请稍候');
    if (!ready || !receipt) throw new Error('请等待高德核实完成后再确认');
    committing.current = true;
    setApplying(true);
    const key = inputKey;
    try {
      const result = await api.applyVerifiedTrip(trip.id, receipt.value.id, trip.revision);
      applied.current = JSON.stringify([
        result.id,
        result.revision,
        contextKey,
        selectionKey(result.planningInput.selectedPlaceIds),
      ]);
      if (currentKey.current === key) {
        setReceipt(null);
        setIssue('');
      }
      return result;
    } catch (error) {
      setReceipt(null);
      setIssue(tripErrorMessage(error));
      setRetry((n) => n + 1);
      throw error;
    } finally {
      committing.current = false;
      setApplying(false);
    }
  }
  return {
    job,
    ready,
    preparing,
    applying,
    issue,
    apply,
    message: applying
      ? '正在保存已核实排程…'
      : ready
        ? '高德核实已就绪，确认即可保存'
        : preparing
          ? `正在提前核实高德路线 · 已核实 ${job?.checkedRoutes ?? 0} 段`
          : issue || '行程已更新',
    retry: (compareMore = false) => {
      applied.current = null;
      refine.current = compareMore;
      setRetry((n) => n + 1);
    },
  };
}
