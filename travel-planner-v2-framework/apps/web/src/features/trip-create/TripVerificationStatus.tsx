import './trip-replan.css';
export default function TripVerificationStatus({
  message,
  preparing,
  ready,
  applying,
  onRetry,
}: {
  message: string;
  preparing: boolean;
  ready: boolean;
  applying: boolean;
  onRetry: () => void;
}) {
  return (
    <section
      className="trip-replan-status"
      aria-label="高德路线核实状态"
      data-status={ready ? 'completed' : preparing ? 'running' : 'idle'}
    >
      <div role="status" aria-live="polite">
        <strong>{message}</strong>
        {preparing && <p>可以继续选景点、修改酒店。核实完成后再确认，原行程会保留到保存成功。</p>}
        {ready && <p>已检查已定位的酒店往返与交通票时间。更改条件后会自动重新核实。</p>}
      </div>
      {!preparing && !applying && (
        <button type="button" onClick={onRetry}>
          {ready ? '继续比较更多路线' : '重新核实路线'}
        </button>
      )}
    </section>
  );
}
