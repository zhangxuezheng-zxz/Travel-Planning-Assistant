const test = require('node:test');
const assert = require('node:assert/strict');
const { TripReplanJobsService } = require('../dist/trips/trip-replan-jobs.service');
const { ApiError } = require('../dist/common/api-error');
const turn = () => new Promise((resolve) => process.nextTick(resolve));
function fixture() {
  let calls = 0,
    writes = 0,
    options,
    commit;
  const base = { id: 'trip', ownerId: 'owner', revision: 1, status: 'planned', days: [] };
  const trips = {
    get: async (owner, id) => {
      if (owner !== 'owner' || id !== 'trip') throw new ApiError('NOT_FOUND', '不存在', 404);
      return base;
    },
    replan: async (_owner, _id, _revision, _places, opts) => {
      calls++;
      options = opts;
      await new Promise((resolve, reject) => {
        opts.signal.addEventListener('abort', () => reject(opts.signal.reason), { once: true });
        commit = () => {
          opts.signal.throwIfAborted();
          opts.onCommitting();
          resolve();
        };
      });
      writes++;
      return { ...base, revision: 2 };
    },
  };
  const jobs = new TripReplanJobsService(trips);
  return {
    jobs,
    get calls() {
      return calls;
    },
    get writes() {
      return writes;
    },
    get options() {
      return options;
    },
    commit: () => commit(),
  };
}
test('任务立即返回，支持进度、重复提交去重及完成后获取结果', async (t) => {
  const f = fixture();
  t.after(() => f.jobs.onModuleDestroy());
  const job = await f.jobs.start('owner', 'trip', 1);
  assert.equal(job.status, 'running');
  assert.equal(f.writes, 0);
  assert.equal((await f.jobs.start('owner', 'trip', 1)).id, job.id);
  assert.equal(f.calls, 1);
  f.options.onProgress({ checkedRoutes: 4, fetchedRoutes: 1, phase: 'routing' });
  assert.equal(f.jobs.get('owner', 'trip', job.id).checkedRoutes, 4);
  f.commit();
  await turn();
  assert.equal(f.jobs.get('owner', 'trip', job.id).status, 'completed');
  assert.equal(f.jobs.get('owner', 'trip', job.id).result.revision, 2);
  assert.equal(f.writes, 1);
});
test('取消运行任务不会保存；其他用户不能查看或取消', async (t) => {
  const f = fixture();
  t.after(() => f.jobs.onModuleDestroy());
  const job = await f.jobs.start('owner', 'trip', 1);
  assert.throws(
    () => f.jobs.get('other', 'trip', job.id),
    (e) => e.getStatus() === 404,
  );
  assert.throws(
    () => f.jobs.cancel('other', 'trip', job.id),
    (e) => e.getStatus() === 404,
  );
  assert.equal(f.jobs.cancel('owner', 'trip', job.id).status, 'cancelled');
  await turn();
  assert.equal(f.writes, 0);
  assert.equal(f.jobs.get('owner', 'trip', job.id).status, 'cancelled');
});
test('进入保存阶段后不再声称可以取消，防止页面与实际保存结果不一致', async (t) => {
  const f = fixture();
  t.after(() => f.jobs.onModuleDestroy());
  const job = await f.jobs.start('owner', 'trip', 1);
  f.options.onCommitting();
  assert.throws(
    () => f.jobs.cancel('owner', 'trip', job.id),
    (e) => e.code === 'REPLAN_SAVING',
  );
  f.commit();
  await turn();
  assert.equal(f.jobs.get('owner', 'trip', job.id).status, 'completed');
});
