import type { Theme, TravelPreferences, TripPace, TransportMode } from '@travel/shared';
import { themeLabels, paceLabels, transportLabels } from './travel-preferences';
import { TravelIcon } from './travel-icons';

interface Props {
  preferences: TravelPreferences;
  setPreferences: (value: TravelPreferences) => void;
  disabled?: boolean;
}
export default function ProfileFields({ preferences, setPreferences, disabled }: Props) {
  return (
    <fieldset className="profile-preferences" disabled={disabled}>
      <legend>旅行偏好</legend>
      <fieldset className="profile-theme-options">
        <legend>旅行主题（可多选）</legend>
        {(Object.keys(themeLabels) as Theme[]).map((theme) => (
          <label key={theme}>
            <input
              type="checkbox"
              checked={preferences.themes.includes(theme)}
              onChange={(event) =>
                setPreferences({
                  ...preferences,
                  themes: event.target.checked
                    ? [...preferences.themes, theme]
                    : preferences.themes.filter((item) => item !== theme),
                })
              }
            />
            <TravelIcon name={theme} />
            <span>{themeLabels[theme]}</span>
          </label>
        ))}
      </fieldset>
      <div className="profile-preference-grid">
        <label>
          旅行节奏
          <select
            value={preferences.pace}
            onChange={(event) =>
              setPreferences({ ...preferences, pace: event.target.value as TripPace })
            }
          >
            {(Object.keys(paceLabels) as TripPace[]).map((item) => (
              <option key={item} value={item}>
                {paceLabels[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          交通偏好
          <select
            value={preferences.transportMode}
            onChange={(event) =>
              setPreferences({
                ...preferences,
                transportMode: event.target.value as TransportMode,
              })
            }
          >
            {(Object.keys(transportLabels) as TransportMode[]).map((item) => (
              <option key={item} value={item}>
                {transportLabels[item]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        每日预算（元 / 人）
        <input
          type="number"
          min={1}
          max={100000}
          step={1}
          value={preferences.dailyBudget ?? ''}
          placeholder="选填，例如 500"
          onChange={(event) =>
            setPreferences({
              ...preferences,
              dailyBudget: event.target.value === '' ? null : Number(event.target.value),
            })
          }
        />
      </label>
    </fieldset>
  );
}
