/**
 * Go Routes email sender (free).
 *
 * Sends the website's emails (password reset links, enquiry notifications and confirmations)
 * from the Gmail account that owns this script. Gmail allows about 100 emails a day this way.
 *
 * Setup (see README.md → "Automatic emails"):
 * 1. Open https://script.google.com while signed in to the business Gmail → New project.
 * 2. Delete everything in the editor and paste this whole file.
 * 3. Replace PASTE-YOUR-SECRET-HERE below with the secret you were given (keep the quotes).
 * 4. Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone → Deploy.
 *    Allow the permissions Google asks for (it needs to send email as you).
 * 5. Copy the Web app URL (ends in /exec). Add it in Cloudflare as the MAIL_URL secret,
 *    and the same secret as MAIL_SECRET.
 *
 * Only requests that include the secret are sent, so nobody else can use this to send mail.
 */
const SECRET = "PASTE-YOUR-SECRET-HERE";

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: "bad request" });
  }
  // A real secret is long; this also catches the placeholder above if it was never replaced.
  if (!SECRET || SECRET.length < 20 || SECRET.indexOf("PASTE") === 0 || data.secret !== SECRET) {
    return reply({ ok: false, error: "wrong secret: check MAIL_SECRET in Cloudflare matches the script" });
  }
  if (!data.to || !data.subject || !data.text) return reply({ ok: false, error: "missing to, subject or text" });
  if (MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: "Gmail's daily email limit is used up" });

  const options = { name: data.fromName || "Go Routes" };
  if (data.html) options.htmlBody = data.html;
  if (data.replyTo) options.replyTo = data.replyTo;
  MailApp.sendEmail(data.to, data.subject, data.text, options);
  return reply({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
}

// Visiting the URL in a browser shows this, which confirms the deployment works.
function doGet() {
  return reply({ ok: true, message: "Go Routes email sender is running." });
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
