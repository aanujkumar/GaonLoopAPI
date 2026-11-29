// WhatsApp Cloud API (Meta). Without WHATSAPP_TOKEN + WHATSAPP_PHONE_ID messages are only logged.
// Note: Meta only allows free-text messages inside a 24h customer window. For first contact create an approved
// template with one {{1}} variable and set WHATSAPP_TEMPLATE in .env.
export const toWaNumber = (p = '') => {
  const d = String(p).replace(/\D/g, '').replace(/^0+/, '');
  return d.length === 10 ? `91${d}` : d;
};

export async function sendWhatsApp(phone, text) {
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: id, WHATSAPP_TEMPLATE: tpl } = process.env;
  const to = toWaNumber(phone);
  if (!token || !id) { console.log(`[WhatsApp not configured] to ${to}: ${text.replace(/\n/g, ' | ')}`); return { sent: false }; }
  const body = tpl
    ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: tpl, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\n/g, ' ').slice(0, 900) }] }] } }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { body: text } };
  const res = await fetch(`https://graph.facebook.com/v20.0/${id}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error?.message || 'WhatsApp API error');
  return { sent: true };
}
