import { useState } from 'react';
import type { ContactChannel, PublicUser, VerificationResponse } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import VerificationCode from './VerificationCode';

type Operation = 'email' | 'phone' | 'password' | 'remove-phone';
export default function AccountSecurity({
  user,
  client,
  onSignOut,
  onBack,
}: {
  user: PublicUser;
  client: ApiClient;
  onSignOut: () => void;
  onBack: () => void;
}) {
  const [operation, setOperation] = useState<Operation | null>(null);
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function open(next: Operation | null) {
    setOperation(next);
    setTarget('');
    setCode('');
    setPassword('');
    setNewPassword('');
    setConfirmation('');
    setError('');
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!operation || busy) return;
    setBusy(true);
    setError('');
    try {
      if (operation === 'password' && newPassword !== confirmation)
        throw new Error('两次输入的新密码不一致');
      const result = await client.request<{ message: string }>(
        operation === 'password'
          ? '/auth/password'
          : operation === 'remove-phone'
            ? '/auth/contact/remove-phone'
            : '/auth/contact',
        {
          body:
            operation === 'password'
              ? { currentPassword: password, newPassword }
              : operation === 'remove-phone'
                ? { currentPassword: password }
                : { channel: operation, target: target.trim(), code, currentPassword: password },
        },
      );
      try {
        sessionStorage.setItem('travel:auth-notice', result.message);
      } catch {
        /* 仅影响通知。 */
      }
      setPassword('');
      setNewPassword('');
      setConfirmation('');
      onSignOut();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '修改失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  const phone = user.phone ? user.phone.replace(/(\d{3})\d{4}(\d{4})$/, '$1****$2') : '未绑定';
  return (
    <section className="sub-page me-page account-security security-page">
      <header className="security-header">
        <button
          type="button"
          disabled={busy}
          aria-label={operation ? '返回账号安全' : '返回我的'}
          onClick={() => (operation ? open(null) : onBack())}
        >
          ‹
        </button>
        <h1>
          {operation
            ? {
                email: '更换邮箱',
                phone: user.phone ? '更换手机' : '绑定手机',
                password: '修改登录密码',
                'remove-phone': '解绑手机号',
              }[operation]
            : '账号安全'}
        </h1>
      </header>
      {!operation && (
        <div className="me-group">
          <button className="me-row" onClick={() => open('email')}>
            <span>
              邮箱
              <small>
                {user.email} · {user.emailVerified ? '已验证' : '未验证'}
              </small>
            </span>
            <span>更换 ›</span>
          </button>
          <button className="me-row" onClick={() => open('phone')}>
            <span>
              手机号
              <small>
                {phone}
                {user.phone && (user.phoneVerified ? ' · 已验证' : ' · 未验证')}
              </small>
            </span>
            <span>{user.phone ? '更换' : '绑定'} ›</span>
          </button>
          <button className="me-row" onClick={() => open('password')}>
            登录密码<span>修改 ›</span>
          </button>
          {user.phone && (
            <button className="me-row" onClick={() => open('remove-phone')}>
              解绑手机号<span>›</span>
            </button>
          )}
        </div>
      )}
      {operation && (
        <form className="profile-form" onSubmit={(event) => void save(event)}>
          <p className="profile-hint">
            {operation === 'remove-phone'
              ? '解绑后只能使用邮箱登录和找回账号。'
              : '更换联系方式或修改密码后，所有设备需重新登录。'}
          </p>
          <fieldset disabled={busy}>
            {(operation === 'email' || operation === 'phone') && (
              <>
                <label>
                  {operation === 'email' ? '新邮箱' : '手机号'}
                  <input
                    autoFocus
                    type={operation === 'email' ? 'email' : 'tel'}
                    required
                    maxLength={320}
                    value={target}
                    onChange={(event) => setTarget(event.target.value)}
                  />
                </label>
                <VerificationCode
                  identity={`${operation}:${target}`}
                  value={code}
                  onChange={setCode}
                  issue={() =>
                    client.request<VerificationResponse>('/auth/contact/code', {
                      body: { channel: operation as ContactChannel, target: target.trim() },
                    })
                  }
                />
              </>
            )}
            <label>
              当前密码
              <input
                type="password"
                required
                autoFocus={operation === 'password' || operation === 'remove-phone'}
                autoComplete="current-password"
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {operation === 'password' && (
              <>
                <label>
                  新密码
                  <input
                    type="password"
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                  />
                </label>
                <label>
                  再次输入新密码
                  <input
                    type="password"
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </label>
              </>
            )}
          </fieldset>
          {error && (
            <p className="profile-alert" role="alert">
              {error}
            </p>
          )}
          <div className="profile-actions">
            <button type="button" disabled={busy} onClick={() => open(null)}>
              取消
            </button>
            <button type="submit" disabled={busy}>
              {busy ? '正在保存…' : '确认并重新登录'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
