import { useEffect, useRef, useState } from 'react';
import type { FootprintMedia } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';

function MediaViewer({ url, name, video }: { url: string; name: string; video?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="memory-photo"
        aria-label={`放大查看：${name}`}
        onClick={() => setOpen(true)}
      >
        {video ? (
          <>
            <video
              disablePictureInPicture
              src={url}
              muted
              playsInline
              preload="metadata"
              aria-hidden="true"
            />
            <span className="memory-play" aria-hidden="true">
              ▶
            </span>
          </>
        ) : (
          <img src={url} alt={name} />
        )}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="memory-lightbox"
          aria-label={name}
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) dialog.current?.close();
          }}
        >
          {video ? (
            <video
              disablePictureInPicture
              src={url}
              aria-label={name}
              controls
              autoPlay
              playsInline
            />
          ) : (
            <img src={url} alt={name} />
          )}
          <button
            type="button"
            className="media-cross"
            aria-label="关闭预览"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </dialog>
      )}
    </>
  );
}

function MediaPreview({
  file,
  client,
  path,
  name,
  video,
}: {
  file?: File;
  client?: ApiClient;
  path?: string;
  name: string;
  video?: boolean;
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let src = '';
    function show(blob: Blob) {
      if (!active) return;
      src = URL.createObjectURL(blob);
      setUrl(src);
    }
    if (file) show(file);
    else if (client && path)
      client
        .blob(path)
        .then(show)
        .catch(() => {
          if (active) setFailed(true);
        });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [file, client, path]);
  if (!url) return <span>{failed ? '附件加载失败' : '附件加载中…'}</span>;
  return <MediaViewer url={url} name={name} video={video} />;
}

export function LocalPreview({ file }: { file: File }) {
  return <MediaPreview file={file} name={file.name} video={file.type.startsWith('video/')} />;
}
export function FootprintMediaView({
  client,
  media,
}: {
  client: ApiClient;
  media: FootprintMedia;
}) {
  return (
    <MediaPreview
      client={client}
      path={`/footprints/media/${media.id}`}
      name={media.originalName}
      video={media.kind === 'video'}
    />
  );
}
export function JournalMediaView({ client, mediaId }: { client: ApiClient; mediaId: string }) {
  return <MediaPreview client={client} path={`/media/${mediaId}`} name="手账图片" />;
}
export function RemoveAttachment({
  name,
  disabled,
  onRemove,
}: {
  name: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      className="media-cross"
      aria-label={`移除：${name}`}
      disabled={disabled}
      onClick={onRemove}
    >
      ×
    </button>
  );
}
