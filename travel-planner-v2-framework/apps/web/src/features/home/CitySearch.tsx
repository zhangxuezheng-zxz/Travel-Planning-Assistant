import { useMemo, useState } from 'react';
import type { Destination } from '@travel/shared';
import { groupCitiesByProvince, searchCities } from '../../lib/city-hierarchy';
import './city-search.css';

/**
 * 可搜索、按省份分层的城市选择器。
 *
 * 输入框留空并展开时先展示省级行政区，点选省份后再展示其地级市；
 * 输入关键词时直接搜索城市名、行政区编码或省份名。
 */
export default function CitySearch({
  cities,
  provinces = [],
  value,
  onSelect,
  placeholder,
  ariaLabel,
  disabled = false,
  inputId,
}: {
  cities: Destination[];
  provinces?: Destination[];
  value?: string;
  onSelect: (id: string) => void;
  placeholder: string;
  ariaLabel: string;
  disabled?: boolean;
  inputId?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [provinceId, setProvinceId] = useState<string | null>(null);
  const selected = cities.find((city) => city.id === value);
  const groups = useMemo(() => groupCitiesByProvince(provinces, cities), [provinces, cities]);
  const activeGroup = groups.find((group) => group.province.id === provinceId);
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => (searching ? searchCities(cities, provinces, query) : []),
    [cities, provinces, query, searching],
  );
  const provinceNameByCityId = useMemo(() => {
    const names = new Map<string, string>();
    for (const group of groups) {
      for (const city of group.cities) names.set(city.id, group.province.name);
    }
    return names;
  }, [groups]);

  function choose(city: Destination) {
    setQuery('');
    setOpen(false);
    setProvinceId(null);
    onSelect(city.id);
  }

  function cityButton(city: Destination) {
    return (
      <li key={city.id}>
        <button
          type="button"
          role="option"
          aria-selected={city.id === value}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(city)}
        >
          <span>{city.name}</span>
          {provinceNameByCityId.get(city.id) && <small>{provinceNameByCityId.get(city.id)}</small>}
        </button>
      </li>
    );
  }

  return (
    <div className="city-search">
      <input
        id={inputId}
        type="search"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        placeholder={selected ? `当前：${selected.name}` : placeholder}
        value={query}
        autoComplete="off"
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          if (event.target.value.trim()) setProvinceId(null);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120);
        }}
      />
      {open && (
        <ul className="city-search-list" role="listbox" aria-label={`${ariaLabel}候选`}>
          {searching ? (
            results.length === 0 ? (
              <li className="city-search-empty">没有匹配的城市</li>
            ) : (
              results.map(cityButton)
            )
          ) : activeGroup ? (
            <>
              <li>
                <button
                  type="button"
                  className="city-search-back"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setProvinceId(null)}
                >
                  ← 返回省份
                </button>
              </li>
              <li className="city-search-group-title" role="presentation">
                {activeGroup.province.name}
              </li>
              {activeGroup.cities.map(cityButton)}
            </>
          ) : groups.length > 0 ? (
            groups.map((group) => (
              <li key={group.province.id}>
                <button
                  type="button"
                  className="city-search-province"
                  aria-haspopup="listbox"
                  aria-expanded={false}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setProvinceId(group.province.id)}
                >
                  <span>{group.province.name}</span>
                  <small>{group.cities.length} 个城市</small>
                </button>
              </li>
            ))
          ) : cities.length > 0 ? (
            cities.slice(0, 30).map(cityButton)
          ) : (
            <li className="city-search-empty">城市目录暂时无法读取</li>
          )}
        </ul>
      )}
    </div>
  );
}
