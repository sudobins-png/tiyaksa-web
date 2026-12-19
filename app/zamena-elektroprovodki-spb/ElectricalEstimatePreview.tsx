'use client';

import Image from 'next/image';
import { X, ZoomIn } from 'lucide-react';
import { useId, useRef } from 'react';

const src = '/estimates/electrical-estimate-35m2.png';
const alt = 'Фрагмент сметы с объемами и стоимостью черновых и чистовых электромонтажных работ';

export function ElectricalEstimatePreview() {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <figure className="m-0">
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        aria-haspopup="dialog"
        className="group relative block cursor-zoom-in overflow-hidden rounded-xl border border-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.current?.showModal) return;
          event.preventDefault();
          dialog.current.showModal();
        }}
      >
        <Image src={src} alt={alt} width={1716} height={550}
          sizes="(max-width: 768px) 100vw, 1100px" className="block h-auto w-full" />
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white group-hover:bg-black">
          <ZoomIn aria-hidden="true" size={17} /> Увеличить смету
        </span>
      </a>
      <figcaption className="mt-2 text-sm text-muted">Фрагмент сметы на электромонтаж.</figcaption>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[1740px] overflow-auto overscroll-contain rounded-xl bg-white p-0 text-ink backdrop:bg-slate-950/75"
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      >
        <div>
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white p-3 md:px-5">
            <h3 id={titleId} className="m-0 text-base font-bold">Фрагмент сметы на электромонтаж</h3>
            <button type="button" aria-label="Закрыть смету" autoFocus
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-slate-200 hover:bg-slate-100"
              onClick={() => dialog.current?.close()}>
              <X aria-hidden="true" size={24} />
            </button>
          </div>
          <p className="m-0 px-3 pt-3 text-sm text-subtle md:hidden">Смахните вбок, чтобы увидеть всю таблицу.</p>
          <div tabIndex={0} role="region" aria-label="Изображение сметы" className="overflow-x-auto overscroll-x-contain p-3">
            <Image src={src} alt={alt} width={1716} height={550} unoptimized
              className="block h-auto w-full min-w-[1100px] max-w-none" />
          </div>
        </div>
      </dialog>
    </figure>
  );
}
