import { useMemo, useState } from 'react';
import type { Destination } from '@travel/shared';

/**
 * 可搜索的城市选择器。
 *
 * 原生 `<select>` 在城市数量接近 400 时只能靠滚动和首字母查找，这里改成
 * 「输入关键词 → 过滤城市名/行政区编码 → 点选」，并保留 `role=listbox` 语义。
 */
export default function CitySearch({
  cities,
  value,
  onSelect,
  placeholder,
  ariaLabel,
}: {
  cities: Destination[];
  value?: string;
  onSelect: (id: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = cities.find((city) => city.id === value);
  const results = useMemo(() => {
    const keyword = query.trim();
    const matched = keyword
      ? cities.filter((city) => city.name.includes(keyword) || city.adcode.startsWith(keyword))
      : cities;
    return matched.slice(0, 30);
  }, [cities, query]);

  return (
    <div className="city-search">
      <input
        type="search"
        aria-label={ariaLabel}
        placeholder={selected ? `当前：${selected.name}` : placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120);
        }}
        autoComplete="off"
      />
      {open && (
        <ul className="city-search-list" role="listbox" aria-label={`${ariaLabel}候选`}>
          {results.length === 0 ? (
            <li className="city-search-empty">没有匹配的城市</li>
          ) : (
            results.map((city) => (
              <li key={city.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={city.id === value}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setQuery('');
                    setOpen(false);
                    onSelect(city.id);
                  }}
                >
                  <span>{city.name}</span>
                  <small>{city.adcode}</small>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
