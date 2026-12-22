interface Payload { name: string; institution: string; link: string }

const TEMPLATES: Record<string, { subject: (p: Payload) => string; body: (p: Payload) => string; button: string }> = {
  verify_email: {
    subject: (p) => `Confirm your email for ${p.institution}`,
    body: (p) => `Hello ${p.name}, confirm your email to open ${p.institution}. This link works for 48 hours.`,
    button: 'Confirm email',
  },
  reset_password: {
    subject: () => 'Reset your password',
    body: (p) => `Hello ${p.name}, use this link to choose a new password for ${p.institution}. It works for 1 hour. If you did not ask for this, ignore this email.`,
    button: 'Choose a new password',
  },
  invite: {
    subject: (p) => `Join ${p.institution}`,
    body: (p) => `Hello ${p.name}, you have been invited to join ${p.institution}. This link works for 7 days.`,
    button: 'Accept invitation',
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderEmail(template: string, payload: Record<string, string>) {
  const t = TEMPLATES[template];
  if (!t) throw new Error(`Unknown email template "${template}"`);
  const p = payload as unknown as Payload;
  return {
    subject: t.subject(p).replace(/[\r\n]+/g, ' '),
    text: `${t.body(p)}\n\n${p.link}\n`,
    html: `<div style="background:#EDF1F4;padding:32px;font-family:Outfit,Segoe UI,Arial,sans-serif;color:#10191A">
<div style="max-width:480px;margin:auto;background:#fff;border-radius:24px;padding:32px">
<p style="font-size:16px;line-height:1.6;margin:0 0 24px">${esc(t.body(p))}</p>
<a href="${esc(p.link)}" style="display:inline-block;background:#122022;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px">${t.button}</a>
</div></div>`,
  };
}
