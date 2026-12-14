export async function alertAdmin(
  env: { BACKUP_ALERT_WEBHOOK_URL?: string },
  title: string,
  detail: Record<string, unknown>,
): Promise<void> {
  const url = env.BACKUP_ALERT_WEBHOOK_URL?.trim();
  const payload = {
    text: `[HIMMIH backup] ${title}`,
    title,
    detail,
    at: new Date().toISOString(),
  };
  console.log(JSON.stringify({ event: 'backup_alert', title, ...detail }));
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    console.log(JSON.stringify({ event: 'backup_alert_failed', title }));
  }
}
