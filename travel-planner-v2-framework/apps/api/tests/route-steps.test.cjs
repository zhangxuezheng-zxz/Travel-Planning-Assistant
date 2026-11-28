const test = require('node:test');
const assert = require('node:assert/strict');
const { routeSteps } = require('../dist/integrations/amap/amap.client.js');

test('步行：正确解析 road_name、step_distance、cost.duration（字符串）', () => {
  const steps = routeSteps({
    steps: [
      {
        instruction: '向北步行436米右转',
        orientation: '北',
        road_name: '长安街',
        step_distance: '436',
        cost: { duration: '349' },
        polyline: '...',
      },
      {
        instruction: '继续步行后到达',
        orientation: '东',
        road_name: '',
        step_distance: '270',
        cost: { duration: '216' },
      },
    ],
  });
  assert.deepEqual(steps, [
    { instruction: '向北步行436米右转', road: '长安街', distanceMeters: 436, durationMinutes: 6 },
    { instruction: '继续步行后到达', road: '', distanceMeters: 270, durationMinutes: 4 },
  ]);
});

test('自驾：正确解析相同字段（数字形式）', () => {
  const steps = routeSteps({
    steps: [
      {
        instruction: '向北行驶437米右转',
        road_name: '北四环',
        step_distance: 437,
        cost: { duration: 161 },
      },
    ],
  });
  assert.deepEqual(steps, [
    { instruction: '向北行驶437米右转', road: '北四环', distanceMeters: 437, durationMinutes: 3 },
  ]);
});

test('多个步骤：每一步都能正确解析', () => {
  const steps = routeSteps({
    steps: [
      { instruction: 'A', road_name: '路1', step_distance: 100, cost: { duration: 60 } },
      { instruction: 'B', road_name: '路2', step_distance: 200, cost: { duration: 120 } },
      { instruction: 'C', road_name: '路3', step_distance: 300, cost: { duration: 180 } },
    ],
  });
  assert.equal(steps.length, 3);
  assert.deepEqual(
    steps.map((step) => step.distanceMeters),
    [100, 200, 300],
  );
  assert.deepEqual(
    steps.map((step) => step.durationMinutes),
    [1, 2, 3],
  );
});

test('可选字段缺失时仍能安全解析，不因单字段缺失失败', () => {
  const steps = routeSteps({
    steps: [
      { instruction: '直行' },
      { instruction: '右转', road_name: '某路' },
      { instruction: '左转', step_distance: '50' },
      { instruction: '掉头', cost: { duration: '90' } },
    ],
  });
  assert.deepEqual(steps, [
    { instruction: '直行', road: '' },
    { instruction: '右转', road: '某路' },
    { instruction: '左转', road: '', distanceMeters: 50 },
    { instruction: '掉头', road: '', durationMinutes: 2 },
  ]);
});

test('空 steps / 非法数值返回空或安全降级，不虚构数据', () => {
  assert.deepEqual(routeSteps({}), []);
  assert.deepEqual(routeSteps({ steps: [] }), []);
  assert.deepEqual(routeSteps({ steps: 'not-array' }), []);
  assert.deepEqual(
    routeSteps({
      steps: [{ instruction: 'x', step_distance: 'abc', cost: { duration: '-1' } }],
    }),
    [{ instruction: 'x', road: '' }],
  );
});

test('公交结构不经过 routeSteps（仅解析步行/自驾 steps），保持隔离', () => {
  assert.deepEqual(routeSteps({ segments: [{ walking: {}, bus: {} }] }), []);
});
