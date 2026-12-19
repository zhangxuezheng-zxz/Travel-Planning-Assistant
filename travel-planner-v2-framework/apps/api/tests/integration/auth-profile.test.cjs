require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { MediaStorageService } = require('../../dist/footprints/media-storage.service');
const { createApp } = require('../../dist/app');
const { VerificationDeliveryService } = require('../../dist/auth/verification-delivery.service');
const { ConfigService } = require('../../dist/config/config.service');
const { VerificationService } = require('../../dist/auth/verification.service');

const connectionString = process.env.AUTH_TEST_DATABASE_URL;
test(
  'auth/profile HTTP integration against isolated PostgreSQL',
  { skip: !connectionString },
  async (t) => {
    const parsed = new URL(connectionString);
    assert.match(parsed.pathname, /_test$/, 'Use a dedicated database ending in _test');
    const pool = new Pool({ connectionString });
    const accounts = [];
    let app;
    t.after(async () => {
      if (app) await app.close();
      await pool.query('DELETE FROM users WHERE email = ANY($1::text[])', [accounts]);
      await pool.end();
    });
    process.env.DATABASE_URL = connectionString;
    process.env.NODE_ENV = 'test';
    process.env.AUTH_DELIVERY_MODE = 'local';
    process.env.AUTH_TOKEN_SECRET = 'auth-profile-integration-only-secret-32bytes';
    app = await createApp({ logger: false, abortOnError: false });
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    async function request(route, body, token, method = 'POST', headers = {}) {
      const response = await fetch(url + '/api' + route, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get('set-cookie'),
      };
    }
    function email() {
      const value = randomUUID() + '@auth-test.invalid';
      accounts.push(value);
      return value;
    }
    async function clearLimits() {
      await pool.query('DELETE FROM auth_rate_limits');
    }
    async function code(target, purpose = 'register', channel = 'email', token) {
      const response = await request(
        token ? '/auth/contact/code' : '/auth/code',
        { target, channel, ...(token ? {} : { purpose }) },
        token,
      );
      assert.equal(response.status, 200);
      assert.match(response.body.developmentCode, /^\d{6}$/);
      return response.body.developmentCode;
    }
    async function register(target = email()) {
      const value = await code(target);
      const response = await request('/auth/register', {
        email: target,
        password: 'Strong-Password-123',
        displayName: '旅行者',
        code: value,
      });
      assert.equal(response.status, 201);
      return { ...response.body, email: target, code: value };
    }
    async function me(token) {
      return request('/users/me', undefined, token, 'GET');
    }
    await t.test('授权与提醒按账号生效，定时开关控制通知，邮件按事件去重', async (t) => {
      await clearLimits();
      const owner = await register(),
        other = await register();
      const token = owner.accessToken;
      const patch = (body) => request('/users/me/settings', body, token, 'PATCH');
      const get = (path = 'settings', auth = token) =>
        request('/users/me/' + path, undefined, auth, 'GET');
      assert.equal((await request('/users/me/settings', undefined, undefined, 'GET')).status, 401);
      assert.equal((await get()).body.location, false);
      assert.equal((await patch({ location: 'true' })).status, 400);
      assert.equal((await patch({ userId: other.user.id })).status, 400);
      assert.equal((await patch({ email: true })).status, 400);
      assert.equal((await request('/media', {}, token)).status, 403);
      assert.equal((await patch({ location: true, media: true, timed: false })).status, 200);
      assert.equal((await request('/media', {}, token)).status, 400);
      await patch({ media: false });
      assert.equal((await request('/media', {}, token)).status, 403);
      assert.equal((await get()).body.location, true);
      assert.equal((await get('settings', other.accessToken)).body.location, false);
      const trip = randomUUID();
      await pool.query(
        `INSERT INTO trips(id,owner_id,title,city_id,status,start_date,end_date)
       VALUES($1,$2,'行李提醒测试',$3,'planned',CURRENT_DATE+1,CURRENT_DATE+2)`,
        [trip, owner.user.id, randomUUID()],
      );
      await pool.query(`INSERT INTO trip_state(trip_id,owner_id,state) VALUES($1,$2,$3)`, [
        trip,
        owner.user.id,
        {
          packing: [{ id: 'a', label: '雨伞', packed: false }],
          packingReminder: { enabled: true, remindAt: new Date(Date.now() - 3000).toISOString() },
        },
      ]);
      const feed = async () => (await get('reminders')).body;
      assert.deepEqual((await feed()).packing, { [trip]: 1 });
      assert.deepEqual((await feed()).due, []);
      await patch({ timed: true });
      assert.deepEqual((await feed()).due, []);
      await pool.query(
        `UPDATE trips SET start_date=(now() AT TIME ZONE 'Asia/Shanghai')::date+14,
       end_date=(now() AT TIME ZONE 'Asia/Shanghai')::date+15 WHERE id=$1`,
        [trip],
      );
      await pool.query(
        `UPDATE trip_state SET state=jsonb_set(state,'{reminders}',jsonb_build_object(
       'enabled',true,'train',true,'saleTime',to_char(now() AT TIME ZONE 'Asia/Shanghai','HH24:MI'))) WHERE trip_id=$1`,
        [trip],
      );
      assert.equal((await feed()).due[0].kind, 'ticket-out');
      assert.deepEqual((await get('reminders', other.accessToken)).body.packing, {});
      const { ReminderService } = require('../../dist/users/reminder.service');
      const delivery = require('../../dist/auth/verification-delivery.service');
      const mock = t.mock.method(delivery, 'sendPlainEmail', async () => {});
      const worker = new ReminderService(pool, {
        values: {
          verification: {
            mode: 'provider',
            smtpHost: 'test.invalid',
            smtpFrom: 'test@test.invalid',
          },
        },
      });
      await worker.update(owner.user.id, { email: true });
      await worker.deliver();
      await worker.deliver();
      assert.equal(mock.mock.callCount(), 1);
      assert.equal(mock.mock.calls[0].arguments[1], owner.email);
      assert.doesNotMatch(mock.mock.calls[0].arguments[3], /雨伞/);
      await pool.query(
        `UPDATE trip_state SET state=jsonb_set(jsonb_set(state,'{packing,0,packed}','true'),'{reminders,enabled}','false') WHERE trip_id=$1`,
        [trip],
      );
      assert.deepEqual((await feed()).packing, {});
      assert.deepEqual((await feed()).due, []);
      await clearLimits();
    });
    await t.test(
      'remembered login respects expiry and logout, account deletion revokes every session',
      async () => {
        await clearLimits();
        const owner = await register();
        const other = await register();
        const password = 'Strong-Password-123';
        const login = () =>
          request('/auth/login', { email: owner.email, password }, undefined, 'POST', {
            'x-remember-device': 'yes',
          });
        const first = await login();
        assert.match(first.cookie, /HttpOnly/i);
        assert.match(first.cookie, /SameSite=Lax/i);
        assert.match(first.cookie, /Max-Age=604[0-9]{3}/);
        const restore = (response) =>
          request('/auth/restore', {}, undefined, 'POST', {
            'x-restore-session': '1',
            Cookie: response.cookie.split(';')[0],
          });
        assert.equal((await restore(first)).body.session.user.id, owner.user.id);
        const loggedOut = await request('/auth/logout', {}, first.body.accessToken, 'POST', {
          Cookie: first.cookie.split(';')[0],
        });
        assert.match(loggedOut.cookie, /Max-Age=0/);
        assert.equal((await restore(first)).body.session, null);
        const expired = await login();
        await pool.query('UPDATE auth_sessions SET expires_at=now() WHERE user_id=$1', [
          owner.user.id,
        ]);
        assert.equal((await restore(expired)).body.session, null);
        const second = await login();
        const third = await login();
        const remove = (data) => request('/auth/delete-account', data, second.body.accessToken);
        const data = { currentPassword: password, confirmation: '注销账号' };
        assert.equal((await remove({ ...data, currentPassword: 'wrong' })).status, 400);
        assert.equal((await remove({ ...data, confirmation: '' })).status, 400);
        assert.equal((await remove({ ...data, userId: other.user.id })).status, 400);
        assert.equal((await me(second.body.accessToken)).status, 200);
        const media = app.get(MediaStorageService);
        const photo = await media.write(Buffer.from('photo'), 'image/jpeg');
        const video = await media.write(Buffer.from('video'), 'video/mp4');
        t.after(async () => {
          await media.delete(photo);
          await media.delete(video);
        });
        const uid = owner.user.id;
        const footprint = randomUUID(),
          journal = randomUUID(),
          asset = randomUUID();
        await pool.query("INSERT INTO trips(owner_id,title) VALUES ($1,'测试行程')", [uid]);
        await pool.query(
          "INSERT INTO footprint_entries(id,owner_id,longitude,latitude,coordinate_system,recorded_on) VALUES ($1,$2,116,39,'GCJ-02',current_date)",
          [footprint, uid],
        );
        await pool.query(
          "INSERT INTO footprint_media(id,entry_id,owner_id,storage_key,kind,original_name,mime_type,size_bytes) VALUES ($1,$2,$3,$4,'photo','p.jpg','image/jpeg',5)",
          [randomUUID(), footprint, uid, photo],
        );
        await pool.query(
          "INSERT INTO journal_entries(id,footprint_id,owner_id,body) VALUES ($1,$2,$3,'测试记录')",
          [journal, footprint, uid],
        );
        await pool.query(
          "INSERT INTO media_assets(id,owner_id,storage_key,mime_type,size_bytes,original_name) VALUES ($1,$2,$3,'video/mp4',5,'v.mp4')",
          [asset, uid, video],
        );
        await pool.query(
          'INSERT INTO journal_media(journal_id,media_id,position) VALUES ($1,$2,0)',
          [journal, asset],
        );
        assert.equal((await remove(data)).status, 200);
        for (const table of [
          'trips',
          'footprint_entries',
          'footprint_media',
          'journal_entries',
          'media_assets',
        ]) {
          assert.equal(
            (await pool.query(`SELECT 1 FROM ${table} WHERE owner_id=$1`, [uid])).rowCount,
            0,
          );
        }
        assert.equal(
          (await pool.query('SELECT 1 FROM journal_media WHERE journal_id=$1', [journal])).rowCount,
          0,
        );
        assert.equal(
          (await pool.query('SELECT 1 FROM auth_sessions WHERE user_id=$1', [uid])).rowCount,
          0,
        );
        await assert.rejects(media.read(photo), { code: 'ENOENT' });
        await assert.rejects(media.read(video), { code: 'ENOENT' });
        assert.equal((await me(third.body.accessToken)).status, 401);
        assert.equal((await restore(second)).body.session, null);
        assert.equal(
          (await pool.query('SELECT id FROM users WHERE id=$1', [owner.user.id])).rowCount,
          0,
        );
        assert.equal((await me(other.accessToken)).status, 200);
        await clearLimits();
      },
    );
    let user;
    await t.test(
      'registration requires code and returns verified identity without password disclosure',
      async () => {
        const target = email();
        const missing = await request('/auth/register', {
          email: target,
          password: 'Strong-Password-123',
          displayName: '测试',
        });
        assert.equal(missing.status, 400);
        user = await register(target);
        assert.equal(user.user.emailVerified, true);
        assert.equal(user.user.onboardingCompleted, false);
        assert.equal(user.user.password_hash, undefined);
        assert.equal((await me(user.accessToken)).body.id, user.user.id);
        const stored = (
          await pool.query('SELECT password_hash FROM users WHERE id=$1', [user.user.id])
        ).rows[0];
        assert.match(stored.password_hash, /^scrypt\$/);
        assert.ok(!stored.password_hash.includes('Strong-Password-123'));
      },
    );
    await t.test('used and wrong-purpose codes cannot register an account', async () => {
      assert.equal(
        (
          await request('/auth/register', {
            email: user.email,
            password: 'Strong-Password-123',
            displayName: '重复',
            code: user.code,
          })
        ).body.code,
        'INVALID_CODE',
      );
      const target = email();
      const value = await code(target, 'reset-password');
      assert.equal(
        (
          await request('/auth/register', {
            email: target,
            password: 'Strong-Password-123',
            displayName: '测试',
            code: value,
          })
        ).body.code,
        'INVALID_CODE',
      );
    });
    await t.test(
      'wrong-code attempts commit, lock after five, and expiry is enforced',
      async () => {
        const target = email();
        const value = await code(target);
        const wrong = value === '000000' ? '111111' : '000000';
        for (let i = 0; i < 5; i++)
          assert.equal(
            (
              await request('/auth/register', {
                email: target,
                password: 'Strong-Password-123',
                displayName: '测试',
                code: wrong,
              })
            ).body.code,
            'INVALID_CODE',
          );
        assert.equal(
          (
            await request('/auth/register', {
              email: target,
              password: 'Strong-Password-123',
              displayName: '测试',
              code: value,
            })
          ).body.code,
          'INVALID_CODE',
        );
        const other = email();
        const expired = await code(other);
        await pool.query(
          "UPDATE auth_challenges SET expires_at = now() - interval '1 second' WHERE consumed_at IS NULL",
        );
        assert.equal(
          (
            await request('/auth/register', {
              email: other,
              password: 'Strong-Password-123',
              displayName: '测试',
              code: expired,
            })
          ).body.code,
          'INVALID_CODE',
        );
      },
    );
    await t.test(
      'resending is throttled and challenge storage never contains plaintext code',
      async () => {
        const target = email();
        const value = await code(target);
        const retry = await request('/auth/code', {
          target,
          channel: 'email',
          purpose: 'register',
        });
        assert.equal(retry.status, 429);
        const stored = (
          await pool.query('SELECT digest FROM auth_challenges WHERE consumed_at IS NULL')
        ).rows;
        assert.ok(stored.every((row) => row.digest.length === 64 && row.digest !== value));
      },
    );
    await t.test('concurrent code consumption creates exactly one account', async () => {
      const target = email();
      const value = await code(target);
      const body = {
        email: target,
        password: 'Strong-Password-123',
        displayName: '并发测试',
        code: value,
      };
      const results = await Promise.all([
        request('/auth/register', body),
        request('/auth/register', body),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
      assert.equal(
        Number(
          (await pool.query('SELECT count(*) AS n FROM users WHERE email=$1', [target])).rows[0].n,
        ),
        1,
      );
    });
    await t.test(
      'profile fields persist, identity injection is rejected and other accounts are isolated',
      async () => {
        const other = await register();
        const patch = {
          displayName: '北京慢游',
          bio: '喜欢博物馆与街巷',
          homeCity: '北京',
          travelPreferences: {
            themes: ['history', 'local'],
            pace: 'relaxed',
            transportMode: 'walking',
            dailyBudget: 300,
          },
        };
        const updated = await request('/users/me', patch, user.accessToken, 'PATCH');
        assert.equal(updated.status, 200);
        const fresh = (await me(user.accessToken)).body;
        for (const key of Object.keys(patch)) assert.deepEqual(fresh[key], patch[key]);
        assert.notEqual((await me(other.accessToken)).body.displayName, patch.displayName);
        assert.equal(
          (await request('/users/me', { email: other.email }, user.accessToken, 'PATCH')).status,
          400,
        );
        assert.equal(
          (
            await request(
              '/users/me',
              { travelPreferences: { ...patch.travelPreferences, dailyBudget: -1 } },
              user.accessToken,
              'PATCH',
            )
          ).status,
          400,
        );
      },
    );
    await clearLimits();
    await t.test(
      'onboarding persists across login, cannot be reset, and skip preserves preferences',
      async () => {
        const newcomer = await register();
        const preferences = {
          themes: ['art', 'nature'],
          pace: 'relaxed',
          transportMode: 'walking',
          dailyBudget: 300,
        };
        assert.equal(
          (
            await request(
              '/users/me',
              { onboardingCompleted: true, travelPreferences: { ...preferences, pace: 'invalid' } },
              newcomer.accessToken,
              'PATCH',
            )
          ).status,
          400,
        );
        assert.equal((await me(newcomer.accessToken)).body.onboardingCompleted, false);
        const saved = await request(
          '/users/me',
          { onboardingCompleted: true, travelPreferences: preferences },
          newcomer.accessToken,
          'PATCH',
        );
        assert.equal(saved.status, 200);
        assert.equal(saved.body.onboardingCompleted, true);
        assert.deepEqual((await me(newcomer.accessToken)).body.travelPreferences, preferences);
        const firstCompleted = (
          await pool.query('SELECT onboarding_completed_at FROM users WHERE id=$1', [
            newcomer.user.id,
          ])
        ).rows[0].onboarding_completed_at;
        await request('/users/me', { onboardingCompleted: true }, newcomer.accessToken, 'PATCH');
        const repeated = (
          await pool.query('SELECT onboarding_completed_at FROM users WHERE id=$1', [
            newcomer.user.id,
          ])
        ).rows[0].onboarding_completed_at;
        assert.deepEqual(repeated, firstCompleted);
        const login = await request('/auth/login', {
          email: newcomer.email,
          password: 'Strong-Password-123',
        });
        assert.equal(login.body.user.onboardingCompleted, true);
        assert.deepEqual(login.body.user.travelPreferences, preferences);
        assert.equal(
          (
            await request(
              '/users/me',
              { onboardingCompleted: false },
              newcomer.accessToken,
              'PATCH',
            )
          ).status,
          400,
        );
        assert.equal((await me(user.accessToken)).body.onboardingCompleted, false);
        // 已选内容未确认时选择跳过，不应写入未确认的偏好。
        const beforeSkip = (await me(user.accessToken)).body.travelPreferences;
        const skipped = await request(
          '/users/me',
          { onboardingCompleted: true },
          user.accessToken,
          'PATCH',
        );
        assert.equal(skipped.body.onboardingCompleted, true);
        assert.deepEqual(skipped.body.travelPreferences, beforeSkip);
      },
    );
    await clearLimits();
    await t.test(
      'legacy accounts must verify email using both code and original password',
      async () => {
        const legacy = await register();
        await pool.query('UPDATE users SET email_verified_at=NULL WHERE id=$1', [legacy.user.id]);
        assert.equal((await me(legacy.accessToken)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: legacy.email, password: 'Strong-Password-123' }))
            .body.code,
          'EMAIL_VERIFICATION_REQUIRED',
        );
        const value = await code(legacy.email, 'verify-email');
        assert.equal(
          (
            await request('/auth/verify-email', {
              email: legacy.email,
              password: 'Wrong-Password-123',
              code: value,
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await request('/auth/verify-email', {
              email: legacy.email,
              password: 'Strong-Password-123',
              code: value,
            })
          ).status,
          200,
        );
        assert.equal(
          (await request('/auth/login', { email: legacy.email, password: 'Strong-Password-123' }))
            .status,
          200,
        );
      },
    );
    await t.test('password reset revokes all devices, pending codes and code replay', async () => {
      const second = await request('/auth/login', {
        email: user.email,
        password: 'Strong-Password-123',
      });
      const value = await code(user.email, 'reset-password');
      const pending = await code(user.email, 'verify-email');
      const reset = await request('/auth/reset-password', {
        channel: 'email',
        target: user.email,
        code: value,
        newPassword: 'New-Password-12345',
      });
      assert.equal(reset.status, 200);
      assert.equal((await me(user.accessToken)).status, 401);
      assert.equal((await me(second.body.accessToken)).status, 401);
      assert.equal(
        (
          await request('/auth/reset-password', {
            channel: 'email',
            target: user.email,
            code: value,
            newPassword: 'Another-Password-123',
          })
        ).body.code,
        'INVALID_CODE',
      );
      assert.equal(
        (
          await request('/auth/verify-email', {
            email: user.email,
            password: 'New-Password-12345',
            code: pending,
          })
        ).body.code,
        'INVALID_CODE',
      );
      assert.equal(
        (await request('/auth/login', { email: user.email, password: 'Strong-Password-123' }))
          .status,
        401,
      );
      user = {
        ...user,
        ...(await request('/auth/login', { email: user.email, password: 'New-Password-12345' }))
          .body,
      };
      assert.equal((await me(user.accessToken)).status, 200);
    });
    await t.test(
      'phone binding requires password, supports login and recovery, invalidates old sessions',
      async () => {
        const phone = '199' + String(Date.now()).slice(-8);
        const value = await code(phone, undefined, 'phone', user.accessToken);
        const wrong = await request(
          '/auth/contact',
          { channel: 'phone', target: phone, code: value, currentPassword: 'Wrong-Password-123' },
          user.accessToken,
        );
        assert.equal(wrong.body.code, 'INCORRECT_PASSWORD');
        assert.equal(
          (
            await request(
              '/auth/contact',
              {
                channel: 'phone',
                target: phone,
                code: value,
                currentPassword: 'New-Password-12345',
              },
              user.accessToken,
            )
          ).status,
          200,
        );
        assert.equal((await me(user.accessToken)).status, 401);
        const logged = await request('/auth/login', {
          email: phone,
          password: 'New-Password-12345',
        });
        assert.equal(logged.status, 200);
        assert.equal(logged.body.user.phoneVerified, true);
        const reset = await code(phone, 'reset-password', 'phone');
        assert.equal(
          (
            await request('/auth/reset-password', {
              channel: 'phone',
              target: phone,
              code: reset,
              newPassword: 'Phone-Reset-Password-123',
            })
          ).status,
          200,
        );
        const fresh = await request('/auth/login', {
          email: user.email,
          password: 'Phone-Reset-Password-123',
        });
        user = { ...user, ...fresh.body };
      },
    );
    await t.test('logout revokes the server session and invalidates a copied token', async () => {
      assert.equal((await request('/auth/logout', {}, user.accessToken)).status, 200);
      assert.equal((await me(user.accessToken)).status, 401);
    });
    await clearLimits();
    await t.test(
      'binding codes belong to their requesting user and changing email revokes the old identity',
      async () => {
        const owner = await register();
        const other = await register();
        const replacement = email();
        const value = await code(replacement, undefined, 'email', owner.accessToken);
        const body = {
          channel: 'email',
          target: replacement,
          code: value,
          currentPassword: 'Strong-Password-123',
        };
        assert.equal(
          (await request('/auth/contact', body, other.accessToken)).body.code,
          'INVALID_CODE',
        );
        assert.equal((await request('/auth/contact', body, owner.accessToken)).status, 200);
        assert.equal((await me(owner.accessToken)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: owner.email, password: 'Strong-Password-123' }))
            .status,
          401,
        );
        assert.equal(
          (await request('/auth/login', { email: replacement, password: 'Strong-Password-123' }))
            .body.user.emailVerified,
          true,
        );
        assert.equal((await me(other.accessToken)).status, 200);
      },
    );
    await t.test(
      'password changes and phone removal require current password and revoke every old token',
      async () => {
        const owner = await register();
        const phone = '198' + String(Date.now()).slice(-8);
        const value = await code(phone, undefined, 'phone', owner.accessToken);
        assert.equal(
          (
            await request(
              '/auth/contact',
              {
                channel: 'phone',
                target: phone,
                code: value,
                currentPassword: 'Strong-Password-123',
              },
              owner.accessToken,
            )
          ).status,
          200,
        );
        const first = (
          await request('/auth/login', { email: phone, password: 'Strong-Password-123' })
        ).body.accessToken;
        assert.equal(
          (
            await request(
              '/auth/password',
              { currentPassword: 'wrong-password', newPassword: 'Changed-Password-123' },
              first,
            )
          ).body.code,
          'INCORRECT_PASSWORD',
        );
        assert.equal(
          (
            await request(
              '/auth/password',
              { currentPassword: 'Strong-Password-123', newPassword: 'Changed-Password-123' },
              first,
            )
          ).status,
          200,
        );
        assert.equal((await me(first)).status, 401);
        const second = (
          await request('/auth/login', { email: owner.email, password: 'Changed-Password-123' })
        ).body.accessToken;
        assert.equal(
          (
            await request(
              '/auth/contact/remove-phone',
              { currentPassword: 'Changed-Password-123' },
              second,
            )
          ).status,
          200,
        );
        assert.equal((await me(second)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: phone, password: 'Changed-Password-123' })).status,
          401,
        );
        const final = (
          await request('/auth/login', { email: owner.email, password: 'Changed-Password-123' })
        ).body;
        assert.equal(final.user.phone, null);
      },
    );
    await t.test(
      'login racing password reset cannot leave a valid session from the old password',
      async () => {
        const owner = await register();
        const value = await code(owner.email, 'reset-password');
        const [login, reset] = await Promise.all([
          request('/auth/login', { email: owner.email, password: 'Strong-Password-123' }),
          request('/auth/reset-password', {
            channel: 'email',
            target: owner.email,
            code: value,
            newPassword: 'Raced-Password-123',
          }),
        ]);
        assert.equal(reset.status, 200);
        assert.ok([200, 401].includes(login.status));
        if (login.status === 200) assert.equal((await me(login.body.accessToken)).status, 401);
        assert.equal((await me(owner.accessToken)).status, 401);
        assert.equal(
          (await request('/auth/login', { email: owner.email, password: 'Raced-Password-123' }))
            .status,
          200,
        );
      },
    );
    await t.test('expired, tampered and sessionless signed tokens are rejected', async () => {
      const owner = await register();
      const pieces = owner.accessToken.split('.');
      const claims = JSON.parse(Buffer.from(pieces[1], 'base64url').toString());
      pieces[1] = Buffer.from(JSON.stringify({ ...claims, sub: randomUUID() })).toString(
        'base64url',
      );
      assert.equal((await me(pieces.join('.'))).status, 401);
      await pool.query(
        "UPDATE auth_sessions SET expires_at = now() - interval '1 second' WHERE user_id=$1",
        [owner.user.id],
      );
      assert.equal((await me(owner.accessToken)).status, 401);
    });
    await clearLimits();
    await t.test(
      'unknown accounts receive the same request message but cannot reset; legacy unverified contacts cannot recover',
      async () => {
        const target = email();
        const value = await code(target, 'reset-password');
        const unknown = await request('/auth/reset-password', {
          channel: 'email',
          target,
          code: value,
          newPassword: 'New-Password-12345',
        });
        assert.equal(unknown.body.code, 'INVALID_CODE');
        const legacy = await register();
        await pool.query('UPDATE users SET email_verified_at=NULL WHERE id=$1', [legacy.user.id]);
        const unverified = await code(legacy.email, 'reset-password');
        assert.equal(
          (
            await request('/auth/reset-password', {
              channel: 'email',
              target: legacy.email,
              code: unverified,
              newPassword: 'New-Password-12345',
            })
          ).body.code,
          'INVALID_CODE',
        );
      },
    );
    await t.test(
      'failed provider delivery never leaves a usable challenge, and provider responses omit dev codes',
      async () => {
        const delivery = app.get(VerificationDeliveryService);
        const original = delivery.send.bind(delivery);
        delivery.send = async () => {
          throw new Error('simulated delivery failure');
        };
        const before = Number(
          (await pool.query('SELECT count(*) AS n FROM auth_challenges')).rows[0].n,
        );
        assert.equal(
          (await request('/auth/code', { channel: 'email', target: email(), purpose: 'register' }))
            .status,
          500,
        );
        assert.equal(
          Number((await pool.query('SELECT count(*) AS n FROM auth_challenges')).rows[0].n),
          before,
        );
        delivery.send = original;
        const settings = app.get(ConfigService).values.verification;
        settings.mode = 'provider';
        settings.smtpHost = 'example.invalid';
        settings.smtpFrom = 'test@example.invalid';
        delivery.send = async () => {};
        const response = await request('/auth/code', {
          channel: 'email',
          target: email(),
          purpose: 'register',
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.developmentCode, undefined);
        settings.mode = 'local';
        delivery.send = original;
      },
    );
    await t.test(
      'persistent limits reject distributed password guessing for the same account',
      async () => {
        await clearLimits();
        const verification = app.get(VerificationService);
        for (let i = 0; i < 12; i++) await verification.limit('integration', 'same-account', 12);
        await assert.rejects(
          verification.limit('integration', 'same-account', 12),
          (failure) => failure.getStatus() === 429,
        );
      },
    );
  },
);
