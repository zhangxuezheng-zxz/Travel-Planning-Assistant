import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  guideChannel,
  guideHandoffUrl,
  guideUrl,
  keywordLimit,
  launchGuideApp,
  readGuideKeyword,
} from './guide-search';
import './guide-search.css';

async function copyKeyword(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    // 模态框打开时，框外的元素无法获得焦点。
    (document.querySelector('.guide-dialog[open]') ?? document.body).append(field);
    field.select();
    field.setSelectionRange(0, text.length);
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
}

function CopyKeyword({ keyword, onCopy }: { keyword: string; onCopy?: () => void }) {
  const [status, setStatus] = useState('');
  async function copy() {
    onCopy?.();
    const ok = await copyKeyword(keyword);
    setStatus(ok ? '已复制，去小红书粘贴搜索即可。' : '复制失败，请长按关键词复制。');
  }
  return (
    <>
      <button type="button" className="guide-copy" disabled={!keyword} onClick={() => void copy()}>
        复制关键词
      </button>
      {status && (
        <p className="guide-status" role="status">
          {status}
        </p>
      )}
    </>
  );
}

function WeChatGuide({ keyword, onClose }: { keyword: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [needsLink, setNeedsLink] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    const original = window.location.href;
    const handoff = new URL(guideHandoffUrl(keyword), original).href;
    // 为微信菜单准备独立的网页地址，关闭后恢复行程，不增加历史记录。
    try {
      window.history.replaceState(window.history.state, '', handoff);
    } catch {
      setNeedsLink(true);
    }
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    return () => {
      element.close?.();
      if (window.location.href === handoff)
        window.history.replaceState(window.history.state, '', original);
    };
  }, [keyword]);

  return (
    <dialog
      className="guide-dialog"
      ref={dialog}
      aria-labelledby="guide-dialog-title"
      onCancel={onClose}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="guide-card">
        <button type="button" className="guide-dismiss" aria-label="关闭跳转引导" onClick={onClose}>
          ×
        </button>
        <div className="guide-symbol" aria-hidden="true">
          ↗
        </div>
        <h2 id="guide-dialog-title">在浏览器中继续搜索</h2>
        <ol>
          {needsLink && (
            <li>
              先点这里<a href={guideHandoffUrl(keyword)}>打开搜索页</a>。
            </li>
          )}
          <li>
            点微信右上角的 <strong>···</strong>。
          </li>
          <li>选择「在浏览器中打开」，再点「去小红书搜索」。</li>
        </ol>
        <p className="guide-keyword">{keyword}</p>
        <CopyKeyword keyword={keyword} />
      </div>
    </dialog>
  );
}

export function GuideSearch({
  query,
  onChange,
  shortcuts = [],
}: {
  query: string;
  onChange: (text: string) => void;
  shortcuts?: string[];
}) {
  const channel = guideChannel(navigator.userAgent, navigator.maxTouchPoints);
  const keyword = query.trim();
  const [status, setStatus] = useState('');
  const [help, setHelp] = useState(false);
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), []);

  function reset() {
    cancel.current?.();
    setStatus('');
  }

  function showHelp() {
    reset();
    setHelp(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!keyword) return;
    if (channel === 'desktop') {
      window.open(guideUrl(keyword), '_blank', 'noopener,noreferrer');
      return;
    }
    reset();
    event.currentTarget.querySelector('input')?.blur();
    setStatus('正在尝试打开小红书…');
    cancel.current = launchGuideApp(
      keyword,
      () => {
        if (channel === 'wechat') showHelp();
        else setStatus('没有打开？可复制关键词，到小红书粘贴搜索。');
      },
      () => setStatus(''),
    );
  }

  return (
    <form className="trip-guide-form" onSubmit={submit}>
      <label>
        想搜什么攻略？
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          maxLength={keywordLimit}
          placeholder="例如：故宫游玩攻略"
          onChange={(event) => {
            reset();
            onChange(event.target.value);
          }}
        />
      </label>
      {shortcuts.length > 0 && (
        <div className="trip-guide-shortcuts">
          {shortcuts.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() => {
                reset();
                onChange(text.slice(0, keywordLimit));
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      <div className="trip-guide-actions">
        <button type="submit" className="workspace-primary" disabled={!keyword}>
          去小红书搜索
        </button>
        {channel !== 'desktop' && <CopyKeyword key={keyword} keyword={keyword} onCopy={reset} />}
      </div>
      {status && (
        <p className="guide-status" role="status">
          {status}
        </p>
      )}
      {channel === 'wechat' && (
        <button className="guide-help" type="button" disabled={!keyword} onClick={showHelp}>
          微信里打不开？查看打开方式 ↗
        </button>
      )}
      {help && <WeChatGuide keyword={keyword} onClose={() => setHelp(false)} />}
    </form>
  );
}

export function GuideSearchPage() {
  const [query, setQuery] = useState(() => readGuideKeyword(window.location.hash));
  return (
    <main className="guide-page">
      <div className="guide-card">
        <span className="guide-brand">随心行 · 出行攻略</span>
        <h1>去小红书找攻略</h1>
        <GuideSearch query={query} onChange={setQuery} />
      </div>
    </main>
  );
}
