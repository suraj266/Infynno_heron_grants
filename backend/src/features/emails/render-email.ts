import type { EmailMessage } from '../../infrastructure/mailer.js';

/** What an email says, before it has a layout. */
export interface EmailContent {
  subject: string;
  paragraphs: readonly string[];
  /** Where to go next. The path is one of the web app. */
  link: { label: string; path: string };
}

const FOOTER = 'Sent by Heron Grants. Nobody reads replies to this address.';

/** The app's own colours, from `tokens.css`. Mail programs don't know its variables. */
const COLOURS = {
  canvas: '#eceff4',
  paper: '#ffffff',
  ink: '#16212c',
  inkFaint: '#5f6d7c',
  accent: '#2c62c6',
} as const;

/** Lays out an email as plain text and as simple HTML, which both say the same. */
export function renderEmail(
  { subject, paragraphs, link }: EmailContent,
  { name, appUrl }: { name: string; appUrl: string },
): Omit<EmailMessage, 'to'> {
  const lines = [`Hello ${name},`, ...paragraphs];
  const address = `${appUrl}${link.path}`;
  return {
    subject,
    text: [...lines, `${link.label}:\n${address}`, `-- \n${FOOTER}`].join('\n\n') + '\n',
    html: toHtml({ subject, lines, label: link.label, address }),
  };
}

interface HtmlParts {
  subject: string;
  lines: readonly string[];
  label: string;
  address: string;
}

/** Styles stand on each element, because many mail programs drop everything else. */
function toHtml({ subject, lines, label, address }: HtmlParts): string {
  const { canvas, paper, ink, inkFaint, accent } = COLOURS;
  const paragraphs = lines
    .map((line) => `<p style="margin:0 0 16px">${escapeHtml(line)}</p>`)
    .join('\n      ');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:${canvas};color:${ink};font:16px/1.5 'Segoe UI',Roboto,'Helvetica Neue',sans-serif">
    <div style="max-width:520px;margin:0 auto;padding:28px;border-radius:16px;background:${paper}">
      <p style="margin:0 0 20px;color:${accent};font-weight:600">Heron Grants</p>
      ${paragraphs}
      <p style="margin:24px 0 0"><a href="${escapeHtml(address)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:${accent};color:${paper};font-weight:600;text-decoration:none">${escapeHtml(label)}</a></p>
    </div>
    <p style="max-width:520px;margin:16px auto 0;color:${inkFaint};font-size:13px;text-align:center">${escapeHtml(FOOTER)}</p>
  </body>
</html>
`;
}

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Titles and names come from PDFs and people, and must not become part of the page. */
function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}
