'use client';
import type { ScanResponse } from '@att/core';
import { Button, IconButton } from '@att/ui';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { signCode } from '@/lib/device';

/** Accepts the link in the QR or the bare code, the same way the server does. */
const bareCode = (text: string) => /\/m\/([^/?#\s]+)/.exec(text)?.[1] ?? text.trim();

/** Sending again is safe: the server marks a student once. So a weak connection is retried instead of failing. */
async function submit(text: string): Promise<ScanResponse> {
  const code = bareCode(text).slice(0, 900);
  const body = { code, signature: await signCode(code) };
  for (let attempt = 1; ; attempt++) {
    try {
      return await api<ScanResponse>('/api/student/scan', 'POST', body);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      if (attempt >= 5 || (status > 0 && status < 500)) throw e;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
}

type Reader = (v: HTMLVideoElement) => Promise<string | null>;
interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } } }

async function makeReader(): Promise<Reader> {
  if (window.BarcodeDetector && (await window.BarcodeDetector.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) {
    const d = new window.BarcodeDetector({ formats: ['qr_code'] });
    return async (v) => (await d.detect(v))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (v) => {
    const scale = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}

export function Scanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'ready' | 'blocked' | 'none'>('starting');
  const found = useRef(onCode);
  found.current = onCode;
  useEffect(() => {
    let live = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    void (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setState('none');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      } catch (e) {
        return live && setState((e as DOMException).name === 'NotFoundError' ? 'none' : 'blocked');
      }
      const v = video.current;
      if (!live || !v) return stream.getTracks().forEach((x) => x.stop());
      v.srcObject = stream;
      await v.play().catch(() => {});
      const read = await makeReader();
      if (live) setState('ready');
      const look = async () => {
        if (!live) return;
        const text = v.readyState >= 2 && v.videoWidth ? await read(v).catch(() => null) : null;
        if (!live) return;
        if (text) { navigator.vibrate?.(60); return found.current(text); }
        timer = setTimeout(look, 100);
      };
      void look();
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  const failed = state === 'blocked' || state === 'none';
  return (
    <div role="dialog" aria-modal="true" aria-label={t('scan.title')} className="fixed inset-0 z-40 bg-ink-2 text-white">
      <video ref={video} muted playsInline className={failed ? 'hidden' : 'size-full object-cover'} />
      {!failed && <div aria-hidden className="absolute inset-0 m-auto size-[min(70vw,320px)] rounded-card border-4 border-white shadow-[0_0_0_200vmax_rgb(16_25_26/0.45)]" />}
      <div className="absolute top-5 right-5"><IconButton autoFocus icon={X} label={t('common.close')} onClick={onClose} /></div>
      {failed ? (
        <div className="absolute inset-0 grid place-content-center gap-3 p-8 text-center"><h1 className="text-2xl font-medium">{t(state === 'none' ? 'scan.none' : 'scan.blocked')}</h1><p>{t(state === 'none' ? 'scan.noneHint' : 'scan.blockedHint')}</p></div>
      ) : <p role="status" className="absolute inset-x-6 bottom-12 mx-auto w-fit rounded-full bg-ink-2 px-5 py-3 text-center">{t(state === 'starting' ? 'scan.starting' : 'scan.hint')}</p>}
    </div>
  );
}

/** Sends a scanned code and shows the full-screen answer. */
export function Result({ text, timezone, onDone, onLogin }: { text: string; timezone: string; onDone: () => void; onLogin: () => void }) {
  const [out, setOut] = useState<ScanResponse | null>(null);
  const [error, setError] = useState('');
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    submit(text).then(setOut, (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return onLogin();
      setError(e instanceof ApiError ? e.message : t('error.server_error'));
    });
  }, [text, onLogin]);
  const finished = out || error;
  useEffect(() => { if (finished) document.getElementById('result-done')?.focus(); }, [finished]);
  if (!finished) return <div role="status" className="fixed inset-0 z-40 grid place-content-center bg-bg-2 text-xl">{t('scan.saving')}</div>;
  const good = out?.result === 'present' || out?.result === 'already';
  const time = out?.at ? new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(out.at)) : '';
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="result-title" aria-describedby="result-text" data-result={out?.result ?? 'failed'} className={`fixed inset-0 z-40 flex animate-rise flex-col p-6 text-center text-ink ${good ? 'bg-lime' : 'bg-pink'}`}>
      <div className="m-auto grid max-w-90 justify-items-center gap-4">
        <span className={`grid size-28 place-items-center rounded-full ${good ? 'bg-lime-deep' : 'bg-pink-deep'}`}>{good ? <Check size={56} aria-hidden /> : <X size={56} aria-hidden />}</span>
        <h1 id="result-title" className="text-[40px] leading-tight font-medium tracking-tight">{out ? t(`result.${out.result}`) : t('result.failed')}</h1>
        <p id="result-text" className="text-lg">{out ? t(`resultHint.${out.result}`, { batch: [out.batchName, out.subject].filter(Boolean).join(' · '), time }) : error}</p>
      </div>
      <Button id="result-done" full onClick={onDone}>{t('common.done')}</Button>
    </div>
  );
}
