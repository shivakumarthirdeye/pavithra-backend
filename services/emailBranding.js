export const EMAIL_THEME_COLOR = "#ff682180";
export const EMAIL_THEME_FALLBACK = "#ffb390";

// The opaque fallback matches the theme color when displayed over white.
export const EMAIL_ACCENT_STYLE = `background-color: ${EMAIL_THEME_FALLBACK}; background-color: ${EMAIL_THEME_COLOR};`;

const LOGO_URL = "https://pavithrajewels.com/pavithrajewelslogo.png";

export const renderBrandedEmail = ({ header = "", content }) => `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin: 0; padding: 0; font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6; background-color: #ffffff; color: #333333;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width: 100%; background-color: #ffffff;">
      <tr>
        <td align="center">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; overflow-wrap: anywhere;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width: 100%; background-color: #ffffff;">
              <tr>
                <td align="center" bgcolor="${EMAIL_THEME_FALLBACK}" style="${EMAIL_ACCENT_STYLE} padding: 30px 20px; color: #222222; text-align: center;">
                  <img src="${LOGO_URL}" alt="Pavithra Jewels logo" width="140" style="display: block; width: 140px; max-width: 100%; height: auto; border: 0; margin: 0 auto 15px;" />
                  ${header}
                </td>
              </tr>
            </table>
            <div style="padding: 20px; text-align: left;">
              ${content}
            </div>
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
