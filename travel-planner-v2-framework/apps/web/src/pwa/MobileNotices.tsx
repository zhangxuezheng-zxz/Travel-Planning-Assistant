import { useEffect, useMemo, useState } from 'react';
import './mobile-notices.css';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'suixin:pwa-hints-dismissed';

function readDismissed(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISS_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function isWeChat() {
  return /MicroMessenger/i.test(navigator.userAgent);
}

function isIOS() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * 移动端全局提示：离线状态、微信内“在浏览器打开”引导、
 * iOS 的“添加到主屏幕”步骤、Android 的安装提示。
 */
export default function MobileNotices() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  const env = useMemo(
    () => ({
      standalone: isStandalone(),
      mobile: isMobile(),
      wechat: isWeChat(),
      ios: isIOS(),
    }),
    [],
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  function dismiss(key: string) {
    const next = [...new Set([...dismissed, key])];
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      /* 存储不可用时仅本次隐藏。 */
    }
  }

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  if (env.standalone || !env.mobile) {
    if (online) return null;
    return (
      <div className="pwa-notices" aria-live="polite">
        <p className="pwa-offline" role="status">
          当前离线：已加载的页面仍可查看，联网后会自动恢复。
        </p>
      </div>
    );
  }
  const showWeChat = env.wechat && !dismissed.includes('wechat');
  const showIos = !env.wechat && env.ios && !dismissed.includes('ios');
  const showInstall =
    !env.wechat &&
    !env.ios &&
    installPrompt !== null &&
    !installed &&
    !dismissed.includes('android');
  if (online && !showWeChat && !showIos && !showInstall) return null;

  return (
    <div className="pwa-notices" aria-live="polite">
      {!online && (
        <p className="pwa-notice pwa-offline" role="status">
          当前离线：已加载的页面仍可查看，联网后会自动恢复。
        </p>
      )}
      {showWeChat && (
        <div className="pwa-notice pwa-guide" role="note">
          <p>
            微信内无法添加到桌面。点右上角 <strong>···</strong> → <strong>在浏览器打开</strong>
            ，即可继续使用并添加到主屏幕。
          </p>
          <button
            type="button"
            className="pwa-dismiss"
            aria-label="关闭提示"
            onClick={() => dismiss('wechat')}
          >
            ×
          </button>
        </div>
      )}
      {showIos && (
        <div className="pwa-notice pwa-guide" role="note">
          <p>
            想装到桌面？点浏览器底部 <strong>分享</strong> → <strong>添加到主屏幕</strong>。
          </p>
          <button
            type="button"
            className="pwa-dismiss"
            aria-label="关闭提示"
            onClick={() => dismiss('ios')}
          >
            ×
          </button>
        </div>
      )}
      {showInstall && (
        <div className="pwa-notice pwa-guide" role="note">
          <p>把「随心行」装到桌面，点开即用。</p>
          <div className="pwa-actions">
            <button type="button" className="pwa-install" onClick={() => void install()}>
              安装到桌面
            </button>
            <button
              type="button"
              className="pwa-dismiss"
              aria-label="关闭提示"
              onClick={() => dismiss('android')}
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
