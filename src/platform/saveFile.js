import { Capacitor } from '@capacitor/core';

// Hand a text file to the user. In the iOS/Android shell it opens the system share sheet
// (Save to Files, Drive, WhatsApp, email). In the browser it downloads, or shares on iPhone web.
// Returns 'shared' | 'downloaded' | 'cancelled'. The native plugins load on demand so the web bundle stays small.
export async function saveTextFile(name, text, mime = 'text/csv', title = 'HLVT') {
  if (Capacitor.isNativePlatform()) {
    try {
      const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
      const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      await Share.share({ title, dialogTitle: title, files: [uri] });
      Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => {});
      return 'shared';
    } catch (e) {
      if (/cancel|dismiss/i.test(String(e?.message || e))) return 'cancelled';
      throw e;
    }
  }
  const file = new File([text], name, { type: mime });
  if (/iPad|iPhone|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
