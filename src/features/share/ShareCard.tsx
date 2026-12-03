import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FitText } from '@/components/FitText';
import { Sheet } from '@/components/Sheet';
import { canShareFiles, renderCard, SOCIAL } from '@/lib/shareImage';

// The WhatsApp cards (0051): the club's red 4:5 card, like Team of the Week.
// Drawn at 540 x 675 and saved at double that.

const label: CSSProperties = {
  fontSize: 14.5,
  fontWeight: 800,
  letterSpacing: '0.12em',
  opacity: 0.8,
  textTransform: 'uppercase',
  fontStretch: '68%',
};

/** The red card: crest and title at the top, a dark strip at the foot. */
export function CardFrame({
  kicker,
  title,
  sub,
  foot,
  footKey,
  height = SOCIAL.height,
  children,
}: {
  /** Taller than 4:5 for a long list (up to 9:16, a phone screen). */
  height?: number;
  kicker: string;
  title: string;
  sub: string;
  foot: [string, string];
  /** A key to the marks, under the foot line. */
  footKey?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="no-shadow flex flex-col overflow-hidden bg-[#d91414] font-sans text-white"
      style={{ width: SOCIAL.width, height }}
    >
      <div className="flex items-center gap-4 px-6 pb-3 pt-6">
        <img src="/crest.png" alt="" className="h-[72px] w-[72px] brightness-0 invert" />
        <div className="min-w-0 flex-1 font-display uppercase leading-none">
          <p
            className="m-0 font-bold"
            style={{ fontSize: 15, letterSpacing: '0.14em', opacity: 0.8 }}
          >
            {kicker}
          </p>
          {/* Names shrink to fit rather than being cut off. */}
          <p className="m-0 font-extrabold" style={{ fontSize: 42 }}>
            <FitText>{title}</FitText>
          </p>
          <p className="m-0 mt-1 font-bold" style={{ fontSize: 19, opacity: 0.9 }}>
            <FitText>{sub}</FitText>
          </p>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-6">{children}</div>
      <div className="flex flex-col gap-1 bg-[#16181d] px-6 py-3.5">
        <div
          className="flex items-center justify-between gap-3 font-display font-bold uppercase"
          style={{ fontSize: 16, letterSpacing: '0.08em' }}
        >
          <span className="shrink-0 whitespace-nowrap" style={{ opacity: 0.75 }}>
            {foot[0]}
          </span>
          <span className="min-w-0 flex-1 text-right">
            <FitText>{foot[1]}</FitText>
          </span>
        </div>
        {footKey && (
          <div className="flex items-center gap-4" style={{ fontSize: 14.5, opacity: 0.85 }}>
            {footKey}
          </div>
        )}
      </div>
    </div>
  );
}

/** A small heading inside a card. */
export function CardLabel({ children }: { children: ReactNode }) {
  return (
    <span className="mb-0.5 mt-3 block font-display" style={label}>
      {children}
    </span>
  );
}

/** A tile: label, a big line, a small line. */
export function CardTile({ title, big, small }: { title: string; big: string; small: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-2xl bg-black/20 px-3.5 py-3">
      <span className="font-display" style={label}>
        {title}
      </span>
      <span className="font-display font-extrabold uppercase leading-none" style={{ fontSize: 26 }}>
        <FitText lines={2}>{big}</FitText>
      </span>
      <span style={{ fontSize: 16, opacity: 0.9 }}>
        <FitText lines={2}>{small}</FitText>
      </span>
    </div>
  );
}

/** A table row: a mark, a name, a note, a number. */
export function CardRow({
  mark,
  name,
  note,
  value,
  valueColour,
}: {
  mark?: string;
  name: string;
  note?: string;
  value: string;
  valueColour?: string;
}) {
  return (
    <div
      className="flex items-center gap-3 border-b border-white/25"
      style={{ minHeight: 47, fontSize: 19.5 }}
    >
      {mark !== undefined && (
        <span
          className="font-display font-extrabold uppercase"
          style={{ width: 40, fontSize: mark.length > 2 ? 15 : 22, opacity: 0.85 }}
        >
          {mark}
        </span>
      )}
      <span className="min-w-0 flex-1 font-bold">
        <FitText>{name}</FitText>
      </span>
      {note && (
        <span className="shrink-0" style={{ fontSize: 16, opacity: 0.85 }}>
          {note}
        </span>
      )}
      <span
        className="shrink-0 whitespace-nowrap text-right font-display font-extrabold"
        style={{ minWidth: 46, fontSize: value.length > 6 ? 19 : 24, color: valueColour }}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * A card in a sheet: a preview, then the phone's share sheet (WhatsApp,
 * Instagram, Save Image). The picture is made as the sheet opens, because
 * iPhones only open the share sheet straight after a tap.
 */
export function CardSheet({
  title,
  fileName,
  onClose,
  children,
  extra,
  renderKey = '',
  height = SOCIAL.height,
  more = [],
}: {
  /** The card's height, when it's taller than 4:5. */
  height?: number;
  title: string;
  fileName: string;
  onClose: () => void;
  children: ReactNode;
  /** Controls under the preview (choosing a side's bench). */
  extra?: ReactNode;
  /** Changes when the card's content does, so the picture is made again. */
  renderKey?: string;
  /** More cards shared along with this one (the wrap's season cards), made off screen. */
  more?: { fileName: string; card: ReactNode }[];
}) {
  const card = useRef<HTMLDivElement>(null);
  const others = useRef<HTMLDivElement>(null);
  const [blobs, setBlobs] = useState<Blob[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string[] | null>(null);
  const shareable = canShareFiles();
  const names = [fileName, ...more.map((m) => m.fileName)];

  /** Every card's node: this one, then the others in order. */
  const nodes = () =>
    [
      card.current?.firstElementChild,
      ...Array.from(others.current?.children ?? []).map((c) => c.firstElementChild),
    ].filter(Boolean) as HTMLElement[];

  useEffect(() => {
    let cancelled = false;
    setBlobs(null);
    const t = setTimeout(() => {
      // One at a time: drawing them all at once can stall a phone.
      void (async () => {
        const out: Blob[] = [];
        for (const node of nodes()) out.push(await renderCard(node));
        if (!cancelled) setBlobs(out);
      })().catch(() => undefined);
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [renderKey, more.length]);

  async function share() {
    const list = nodes();
    if (!list.length) return;
    setBusy(true);
    setError(null);
    try {
      const made = blobs?.length === list.length ? blobs : await Promise.all(list.map(renderCard));
      const files = made.map(
        (b, i) => new File([b], names[i] ?? `card-${i}.png`, { type: 'image/png' }),
      );
      if (shareable) {
        try {
          await navigator.share({ files, title });
        } catch (e) {
          // Closing the sheet is fine; anything else, the pictures to save by hand.
          if ((e as Error).name !== 'AbortError')
            setFallback(files.map((f) => URL.createObjectURL(f)));
        }
      } else {
        for (const f of files) {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(f);
          link.download = f.name;
          link.click();
          URL.revokeObjectURL(link.href);
        }
      }
    } catch {
      setError('Could not make the image. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const scale = 0.56;
  const count = 1 + more.length;
  return (
    <Sheet title={fallback ? 'Save the pictures' : title} onClose={onClose}>
      {fallback ? (
        <>
          <p className="mb-3 text-sm">
            Press and hold each picture, then tap Save to Photos (or Save image).
          </p>
          <div className="flex flex-col gap-3">
            {fallback.map((url, i) => (
              <img key={url} src={url} alt={`${title} ${i + 1}`} className="w-full rounded-xl" />
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div
            className="overflow-hidden rounded-xl shadow-lg"
            style={{ width: SOCIAL.width * scale, height: height * scale }}
          >
            <div ref={card} style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              {children}
            </div>
          </div>
          {/* The other cards, drawn off screen for the pictures. */}
          {more.length > 0 && (
            <div
              aria-hidden="true"
              ref={others}
              className="pointer-events-none fixed left-[-10000px] top-0"
            >
              {more.map((m) => (
                <div key={m.fileName}>{m.card}</div>
              ))}
            </div>
          )}
          {more.length > 0 && (
            <p className="m-0 text-center text-sm text-ink-soft">
              Shares {count} pictures together: this one, then {more.length} more.
            </p>
          )}
          {extra}
          {error && (
            <p className="m-0 text-sm font-semibold text-[#b3261e] dark:text-[#ff8a97]">{error}</p>
          )}
          <button
            type="button"
            className="min-h-[50px] w-full rounded-full bg-[#1f7a4d] text-base font-extrabold text-white disabled:opacity-60"
            disabled={busy}
            onClick={() => void share()}
          >
            {busy
              ? count > 1
                ? 'Making pictures'
                : 'Making image'
              : shareable
                ? count > 1
                  ? `Share ${count} pictures`
                  : 'Share image'
                : count > 1
                  ? `Download ${count} pictures`
                  : 'Download image'}
          </button>
          <p className="m-0 text-center text-xs text-ink-soft">
            {shareable
              ? "Opens your phone's share sheet: WhatsApp, Instagram, anywhere."
              : 'Saves the picture to send from your phone.'}
          </p>
        </div>
      )}
    </Sheet>
  );
}
