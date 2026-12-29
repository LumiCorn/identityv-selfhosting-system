import { Capacitor, registerPlugin } from '@capacitor/core';

export interface ReleaseInfo {
  tagName: string;
  name: string;
  htmlUrl: string;
  apkUrl?: string;
}

interface UpdateInstallerPlugin {
  downloadAndInstall(options: { url: string }): Promise<{ started?: boolean; needsPermission?: boolean; downloadId?: number }>;
}

const UpdateInstaller = registerPlugin<UpdateInstallerPlugin>('UpdateInstaller');

const repository = (import.meta.env.VITE_GITHUB_REPOSITORY || '').trim();
const currentVersion = (import.meta.env.VITE_APP_VERSION || '0.1.0').replace(/^v/, '');

const compareVersions = (left: string, right: string) => {
  const a = left.split('.').map((part) => Number(part) || 0);
  const b = right.split('.').map((part) => Number(part) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) - (b[index] || 0);
  }
  return 0;
};

export const updateConfig = { repository, currentVersion };
export const isAndroidApp = Capacitor.getPlatform() === 'android';

export async function downloadAndInstallApk(url: string) {
  if (!isAndroidApp) return { started: false };
  return UpdateInstaller.downloadAndInstall({ url });
}

export async function checkLatestRelease(): Promise<ReleaseInfo | null> {
  if (!repository || repository === 'OWNER/REPOSITORY') return null;
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Error(`GitHub Releases 请求失败：${response.status}`);
  const release = await response.json();
  const tagName = String(release.tag_name || '');
  if (!tagName || compareVersions(tagName.replace(/^v/, ''), currentVersion) <= 0) return null;
  const assets: Array<{ name?: unknown; browser_download_url?: unknown }> = Array.isArray(release.assets) ? release.assets : [];
  const apk = assets.find((asset) => String(asset.name || '').endsWith('.apk'));
  return {
    tagName,
    name: String(release.name || tagName),
    htmlUrl: String(release.html_url || `https://github.com/${repository}/releases`),
    apkUrl: apk?.browser_download_url ? String(apk.browser_download_url) : undefined,
  };
}
