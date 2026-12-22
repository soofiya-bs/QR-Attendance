'use client';
import type { SessionLive } from '@att/core';
import { Button, ButtonLink, cx, Notice } from '@att/ui';
import { create } from 'qrcode';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Confirm } from '@/components/confirm';
import { t } from '@/i18n';
import { api, useApi } from '@/lib/api';
import { useLiveRefresh } from '@/lib/live';

export default function Projector() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<SessionLive>(`/api/sessions/${id}/live`);
  useLiveRefresh(reload, 500);
  const [closing, setClosing] = useState(false);
  // The server's clock decides everything; this only corrects the countdown for a computer whose clock is wrong.
  const offset = useRef(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!data) return;
    offset.current = Date.parse(data.serverNow) - Date.now();
    const tick = setInterval(() => setNow(Date.now() + offset.current), 200);
    return () => clearInterval(tick);
  }, [data]);
  // Ask again just after the code changes and just after closing, and every 5 seconds in any case.
  const nextAt = data?.code ? Math.min(Date.parse(data.code.nextAt), Date.parse(data.session.endsAt)) : null;
  useEffect(() => {
    if (!data?.session.open) return;
    const wait = nextAt ? nextAt - (Date.now() + offset.current) + 60 : 1000;
    const timer = setTimeout(reload, Math.min(5000, Math.max(300, wait)));
    return () => clearTimeout(timer);
  }, [data, error, nextAt, reload]);
  useEffect(() => {
    // Stops the classroom computer from going to sleep while the code is on screen.
    let lock: { release(): Promise<void> } | undefined;
    void navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {});
    return () => void lock?.release();
  }, []);

  if (!data) return error ? <main className="grid min-h-dvh place-items-center p-6"><div className="grid gap-4"><Notice tone="error">{error.message}</Notice><ButtonLink href="/" variant="neutral" full>{t('common.back')}</ButtonLink></div></main> : null;
  const s = data.session;
  const left = Math.max(0, Math.ceil((Date.parse(s.endsAt) - (now || Date.parse(data.serverNow))) / 1000));
  const title = <><h1 className="text-[clamp(28px,3.6vw,64px)] leading-tight font-medium tracking-tight break-words">{s.batchName}</h1><p className="text-[clamp(16px,1.4vw,26px)] text-muted">{[s.courseName, s.subject].filter(Boolean).join(' · ')}</p></>;

  if (!s.open) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <div className="frosted animate-rise rounded-card px-[6vw] py-[7vh] text-center">
          <p className="mb-2 text-[clamp(18px,1.8vw,30px)]">{t('projector.closed')}</p>
          {title}
          <p className="my-[4vh] rounded-card bg-lime px-10 py-6 text-[clamp(32px,4.4vw,80px)] font-medium tabular-nums">{t('sessions.present', { present: s.present, total: s.total })}</p>
          <div className="flex justify-center gap-2"><ButtonLink href={`/sessions/${id}`}>{t('projector.records')}</ButtonLink><ButtonLink href="/take-attendance" variant="neutral">{t('projector.exit')}</ButtonLink></div>
        </div>
      </main>
    );
  }
  const tile = 'rounded-card p-[clamp(16px,2vw,36px)]';
  const label = 'text-[clamp(14px,1.2vw,22px)]';
  return (
    <main className="grid min-h-dvh items-center gap-[3vw] p-[3vw] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="frosted mx-auto w-full max-w-[min(100%,82dvh)] rounded-card p-[2vw]">
        <div className="relative rounded-tile bg-white p-[4%]">
          {data.code && <QrImage text={data.code.url} />}
          <span className="absolute inset-0 m-auto grid size-[17%] place-items-center rounded-[20%] bg-white"><img src="/icon.svg" alt="" className="size-[84%]" /></span>
        </div>
        {data.code && <div aria-hidden className="mt-[1.5vw] h-1.5 overflow-hidden rounded-full bg-chip"><div className="h-full rounded-full bg-ink-2 transition-[width] duration-200 ease-linear" style={{ width: `${Math.min(100, Math.max(0, (Date.parse(data.code.nextAt) - now) / (data.code.rotateSeconds * 10)))}%` }} /></div>}
      </div>
      <div className="grid min-w-0 gap-[2vh]">
        <div>{title}</div>
        <div className={cx(tile, left <= 60 ? 'bg-pink' : 'bg-lime')}>
          <p className={label}>{t('projector.closes')}</p>
          <p role="timer" className="text-[clamp(72px,11vw,200px)] leading-none font-semibold tracking-tight tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
        </div>
        <div className="grid grid-cols-2 gap-[2vh]">
          <div className={cx(tile, 'bg-teal')}><p className={label}>{t('projector.present')}</p><p className="text-[clamp(36px,4.6vw,84px)] leading-tight font-medium tabular-nums">{s.present}<span className="text-[0.5em]"> / {s.total}</span></p></div>
          <div className={cx(tile, 'bg-pink')}><p className={label}>{t('projector.rejected')}</p><p className="text-[clamp(36px,4.6vw,84px)] leading-tight font-medium tabular-nums">{data.rejected}</p></div>
        </div>
        <section aria-label={t('projector.latest')} className="min-h-[7vh]">
          {data.recent.length ? <ul className="flex flex-wrap gap-2">{data.recent.map((r) => <li key={r.id} className="animate-rise rounded-full bg-solid px-4 py-2 text-[clamp(15px,1.3vw,24px)]">{r.name}</li>)}</ul> : <p className={cx(label, 'text-muted')}>{t('projector.waiting')}</p>}
        </section>
        <p className={label}>{t('projector.how')}</p>
        {error && <Notice tone="error">{t('projector.offline')}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button variant="neutral" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>{t('projector.full')}</Button>
          <Button variant="neutral" onClick={() => setClosing(true)}>{t('session.close')}</Button>
          <ButtonLink href="/take-attendance" variant="neutral">{t('projector.exit')}</ButtonLink>
        </div>
      </div>
      {closing && <Confirm title={t('session.close')} text={t('session.closeAsk')} action={t('session.close')} onClose={() => setClosing(false)} onConfirm={async () => { await api(`/api/sessions/${id}/close`, 'POST'); setClosing(false); await reload(); }} />}
    </main>
  );
}

/** Level H survives 30% damage, which leaves room for the logo in the middle. */
function QrImage({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = create(text, { errorCorrectionLevel: 'H' });
    let path = '';
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { size: modules.size, path };
  }, [text]);
  return <svg role="img" aria-label={t('projector.qr')} data-code={text} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="block w-full"><path d={path} fill="#10191a" /></svg>;
}
