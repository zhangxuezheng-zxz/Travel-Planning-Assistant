import { useState, type ReactNode } from 'react';
const paths = {
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  sliders: 'M3 7h8m4 0h6M3 17h3m4 0h11M11 4v6M7 14v6',
  font: 'M3 19 9 4l6 15M5 14h8m3-4h6m-3 0v9',
  palette: 'M12 3a9 9 0 100 18c2 0 3-1 2-3s0-3 2-3h2c5 0 3-12-6-12zM7 10h1m3-3h1m4 2h1',
  bell: 'M4 17h16l-2-4V9a6 6 0 00-12 0v4zM10 20q2 2 4 0',
  message: 'M3 4h18v13H9l-6 4z',
  help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9 8a3 3 0 116 1c0 2-3 2-3 5m0 3v.1',
  info: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 10v7m0-11v1',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 018 0v3',
  exit: 'M10 3H4v18h6m-1-9h12m-4-4 4 4-4 4',
};
export function RowLabel({ icon, children }: { icon: keyof typeof paths; children: ReactNode }) {
  return (
    <span className="me-label">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={paths[icon]} />
      </svg>
      {children}
    </span>
  );
}
export function Favorites({
  items,
  change,
}: {
  items: string[];
  change: (items: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  return (
    <details>
      <summary>
        <RowLabel icon="bookmark">我的收藏</RowLabel>
      </summary>
      <div className="favorite-toolbar">
        <button onClick={() => setAdding(!adding)}>{adding ? '取消' : '＋ 添加收藏'}</button>
      </div>
      {adding && (
        <form
          className="me-add"
          onSubmit={(e) => {
            e.preventDefault();
            const value = name.trim();
            if (value && !items.includes(value)) {
              change([...items, value]);
              setName('');
              setAdding(false);
            }
          }}
        >
          <input
            aria-label="收藏地点名称"
            placeholder="输入地点名称"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
          <button disabled={!name.trim() || items.includes(name.trim())}>收藏</button>
        </form>
      )}
      <ul className="favorite-chips">
        {items.map((item) => (
          <li key={item}>
            {item}
            <button
              aria-label={`移除收藏${item}`}
              onClick={() => change(items.filter((n) => n !== item))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
