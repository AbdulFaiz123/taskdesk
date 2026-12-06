// ⇧I: pair the Taskdesk iPhone app with this Taskdesk, without a Mac or SSH. A QR code of my own pairing link
// (GET /api/mobile/pair: this machine's Tailscale address and my token) to scan with the iPhone camera, and
// "Open in the app" for when this page is open in Safari on the iPhone itself. The token text never shows.
// On a Mac that is connected to a server, the iPhone belongs to the server: this page says so first, and this Mac's
// own code (its private side only) stays folded behind a button.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from './api.ts';
import { here } from './mode.ts';
import { CloseButton, Surface } from './surface.tsx';

export function PairPhone({ onClose, serverHost }: { onClose: () => void; serverHost?: string | null }) {
  const [showLocal, setShowLocal] = useState(!serverHost);
  const [link, setLink] = useState<{ url: string; host: string; port: number } | null>(null);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!showLocal) return;
    let live = true;
    api
      .mobilePair()
      .then(async (r) => {
        const img = await QRCode.toDataURL(r.url, { errorCorrectionLevel: 'M', margin: 2, width: 240 });
        if (!live) return;
        setLink(r);
        setQr(img);
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [showLocal]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [onClose]);

  const openInApp = showLocal && link && (
    <a className="btn sm primary" href={link.url} data-tip="On the phone itself: opens the pairing in the Taskdesk app">
      Open in the app
    </a>
  );
  return (
    <Surface onClose={onClose} className="pair-dialog">
      <div className="mpage-head">
        <h2>Mobile app</h2>
        <span className="mrow-fill" />
        {serverHost ? (
          <a className="btn sm primary" href={`${serverHost.startsWith('http') ? serverHost : `https://${serverHost}`}/#settings=iphone`} target="_blank" rel="noreferrer" data-tip="your phone pairs with the server, where your tasks run">
            Open the server's pairing
          </a>
        ) : (
          openInApp
        )}
      </div>
      {serverHost && (
        <div className="mgroup">
          <div className="mrow set-row">
            <span className="set-label">
              Pairs with <span className="mono">{serverHost.replace(/^https?:\/\//, '')}</span>
            </span>
            {!showLocal && (
              <button type="button" className="btn sm ghost" onClick={() => setShowLocal(true)} data-tip="Pairs the phone with this computer's private side only (private sessions)">
                Show this computer's code
              </button>
            )}
            {showLocal && openInApp}
          </div>
        </div>
      )}
      {showLocal && (
        <div className="mgroup">
          <div className="mgroup-head" data-tip={`The phone must be on the same Tailscale network as ${here()}${link ? `; the app connects to ${link.host}:${link.port}` : ''}`}>
            {serverHost ? "This computer's private side: scan" : 'Scan'} with the phone camera, then confirm in the app
          </div>
          {error ? (
            <div className="mrow field-error">{error}</div>
          ) : (
            <div className="mrow pair-qr">{qr ? <img src={qr} width={220} height={220} alt="Pairing code for the Taskdesk mobile app" /> : <span className="skel-line w40" />}</div>
          )}
          {!error && <p className="mgroup-note pair-warn">Keep this code private: whoever scans it controls your tasks.</p>}
        </div>
      )}
      <div className="dialog-bar">
        <CloseButton onClose={onClose} />
      </div>
    </Surface>
  );
}
