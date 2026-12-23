// ================================================================
// LEADERBOARD — js/scan.js
// Point the camera at a QR code. onText(text) runs once, with what it says.
// Uses the browser's own reader where there is one, and jsQR (loaded by index.html) elsewhere.
// ================================================================

export async function scanQr(onText) {
  const el = document.createElement('div');
  el.className = 'tn-scan';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Scan a QR code');
  el.innerHTML = '<video playsinline muted></video><i aria-hidden="true"></i><p>Hold the QR code inside the square</p><button type="button" class="su-next">Cancel</button>';
  document.body.appendChild(el);
  const video = el.querySelector('video'), note = el.querySelector('p');
  let stream = null, open = true;
  const close = () => { open = false; stream?.getTracks().forEach(t => t.stop()); el.remove(); };
  el.querySelector('button').addEventListener('click', close);
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!open) { close(); return; }
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    note.textContent = e?.name === 'NotAllowedError' ? 'The camera is switched off for Leaderboard. Allow it in your phone’s settings, or type the code instead.' : 'The camera could not be opened. Type the code instead.';
    return;
  }
  let reader = null;
  try { if ('BarcodeDetector' in window) reader = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch {}
  const canvas = document.createElement('canvas'), draw = canvas.getContext('2d', { willReadFrequently: true });
  const look = async () => {
    if (!open) return;
    let text = '';
    try {
      const w = video.videoWidth, h = video.videoHeight;
      if (w && h) {
        if (reader) text = (await reader.detect(video))[0]?.rawValue ?? '';
        else if (window.jsQR) {
          const k = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
          draw.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = draw.getImageData(0, 0, canvas.width, canvas.height);
          text = window.jsQR(img.data, img.width, img.height)?.data ?? '';
        }
      }
    } catch { reader = null; }
    if (!open) return;
    if (text) { close(); onText(text); return; }
    setTimeout(look, 180);
  };
  look();
}
