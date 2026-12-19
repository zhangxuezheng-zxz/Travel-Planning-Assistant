import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, ChatNotice, Place, Trip } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';
import { isModelUnavailable, isRateLimited, sendChatMessage } from './chat-client';
import ChatTripPicker from './ChatTripPicker';
import { tripEntryPath } from '../trip-create/host-integration';
import { FALLBACK_NOTE, fallbackReply } from './chat-fallback';

interface Bubble {
  role: 'user' | 'assistant';
  text: string;
  /** 本地兜底或出错时置位，界面上要明确标注，不能冒充模型回答。 */
  degraded?: boolean;
  /** 服务端准确性校验的非阻断提示。 */
  notices?: ChatNotice[];
}

export interface HomeChatPanelProps {
  client: ApiClient;
  cityId?: string;
  cityName?: string;
  places: Place[];
  nearbyNames?: string[];
  cityNames: ReadonlyMap<string, string>;
}

/** 首页「旅行灵感」对话：请求服务端模型，失败时才退回本地目录提示。 */
export default function HomeChatPanel(props: HomeChatPanelProps) {
  const [trip, setTrip] = useState<Trip | null>(null);
  return (
    <Conversation
      key={trip?.id ?? props.cityId ?? 'home'}
      {...props}
      trip={trip}
      setTrip={setTrip}
    />
  );
}
function Conversation({
  client,
  cityId,
  cityName,
  places,
  nearbyNames,
  cityNames,
  trip,
  setTrip,
}: HomeChatPanelProps & { trip: Trip | null; setTrip: (trip: Trip | null) => void }) {
  const [messages, setMessages] = useState<Bubble[]>([]);
  const [input, setInput] = useState('');
  const [topic, setTopic] = useState(0);
  const destination = cityName || '当地';
  const ideas = [
    [
      cityName ? '第一次去' + destination + '，有哪些值得去的景点？' : '附近有什么值得去的景点？',
      '安排一条半日步行路线',
      '推荐几个适合拍照的地方',
    ],
    ['附近有哪些特色小吃？', '推荐一家适合晚餐的本地餐厅', '帮我规划一条美食路线'],
    ['帮我按距离安排景点顺序', '下雨天适合去哪儿？', '出发前要准备哪些东西？'],
  ];
  // 导入行程后的路线优化、美食推荐、宽松日期调整目前没有真实功能，不展示这些入口。
  const quickPrompts = trip ? [] : ideas[topic];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 组件卸载或城市切换时丢掉在途请求，避免把旧回答写进新会话。
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending]);

  async function send() {
    const text = input.trim();
    if (!text || pending) return;

    const history: ChatMessage[] = [
      ...messages.map((message) => ({ role: message.role, content: message.text })),
      { role: 'user', content: text },
    ];
    setMessages((current) => [...current, { role: 'user', text }]);
    setInput('');
    setError('');
    setPending(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const reply = await sendChatMessage(client, history, {
        context: trip
          ? { tripId: trip.id }
          : {
              cityId,
              cityName: cityName ?? undefined,
              placeNames: [
                ...new Set([...(nearbyNames ?? []), ...places.map((place) => place.name)]),
              ].slice(0, 20),
            },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: reply.reply, notices: reply.notices },
      ]);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (trip && isModelUnavailable(failure)) {
        setError('AI 暂时无法分析此行程，请稍后重试。');
        return;
      }
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      if (isModelUnavailable(failure)) {
        setMessages((current) => [
          ...current,
          {
            role: 'assistant',
            text: fallbackReply(text, cityName ?? null, places),
            degraded: true,
          },
        ]);
      } else if (isRateLimited(failure)) {
        setError('发送太快了，请稍等一会儿再问。');
      } else {
        setError(failure instanceof ApiError ? failure.message : 'AI 助手暂时连不上，请稍后重试。');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setPending(false);
    }
  }

  return (
    <div data-empty={!messages.length} className="chat-panel" aria-label="旅行灵感对话">
      <div className="chat-scroll-area">
        <div className="chat-messages" ref={listRef} aria-live="polite">
          {messages.length === 0 ? (
            <p className="chat-hint">{trip ? '这趟旅程，想先聊哪一天？' : '这次想去哪儿？'}</p>
          ) : (
            messages.map((message, index) => (
              <div
                key={index}
                className={message.role === 'user' ? 'chat-turn is-user' : 'chat-turn'}
              >
                {message.role === 'user' ? (
                  <p className="chat-message is-user">{message.text}</p>
                ) : (
                  <div className="chat-message is-assistant chat-markdown">
                    <Markdown
                      remarkPlugins={[remarkGfm]}
                      skipHtml
                      components={{
                        a: ({ href, children }) =>
                          href && /^https?:\/\//i.test(href) ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">
                              {children}
                            </a>
                          ) : (
                            <>{children}</>
                          ),
                        img: ({ alt }) => <>{alt}</>,
                      }}
                    >
                      {message.text}
                    </Markdown>
                  </div>
                )}
                {message.degraded && <p className="chat-note">{FALLBACK_NOTE}</p>}
                {message.notices?.map((notice) => (
                  <p key={notice.code} className="chat-note">
                    {notice.message}
                  </p>
                ))}
              </div>
            ))
          )}
          {pending && (
            <p className="chat-message is-assistant is-pending" role="status">
              正在思考…
            </p>
          )}
        </div>
        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
        {!trip && !messages.length && (
          <div className="assistant-topics" aria-label="提问主题">
            {['逛景点', '找美食', '做计划'].map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={i === topic}
                onClick={() => setTopic(i)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {quickPrompts.length > 0 && (
          <div className="chat-quick-prompts" aria-label="快捷提问">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={pending}
                onClick={() => setInput(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
        <ChatTripPicker client={client} selected={trip} onSelect={setTrip} cityNames={cityNames} />
        {trip && messages.some((m) => m.role === 'assistant' && !m.degraded) && (
          <a className="chat-trip-edit" href={tripEntryPath({ view: 'edit', tripId: trip.id })}>
            查看行程并手动调整
          </a>
        )}
      </div>
      <div className="chat-input-row">
        <input
          type="text"
          value={input}
          aria-label="向旅行助手提问"
          placeholder="说说你的旅行计划"
          maxLength={2000}
          disabled={pending}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void send();
          }}
        />
        <button type="button" onClick={() => void send()} disabled={pending || !input.trim()}>
          {pending ? '发送中…' : '发送'}
        </button>
      </div>
    </div>
  );
}
