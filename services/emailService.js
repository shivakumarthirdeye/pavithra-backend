import { sendEmail } from "./sendMail.js";

// ====== Branding (change these values) ======
// Must be a public https:// URL. Gmail blocks local or base64 images.
const LOGO_URL = "https://YOUR-WEBSITE-DOMAIN/pavithrajewelslogo.png";
// Accent color (header underline and "View order" button)
const BRAND_COLOR = "#0077cc";

const logoHtml = `
  <div style="text-align: center; margin-bottom: 15px;">
    <img src="${LOGO_URL}" alt="Pavithra Jewellery" width="140" style="display: block; margin: 0 auto; max-width: 140px; height: auto; border: 0;" />
  </div>
`;

// Send confirmation email afte order
export const sendConfirmationEmail = async (order, customerName) => {

  try {

    const productsHtml = order.products.map(product => `
        <tr style="color: #555555; font-size: 13px;">
          <td style="text-align: left;">${product.productName}</td>
          <td style="text-align: left;">${product.quantity}</td>
          <td style="text-align: left;">${product.totalPrice}</td>
        </tr>
      `).join('');

    const adminHtml = `
       <body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #ffffff; color: #222222;">
    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; overflow: hidden;">
      <div style="background-color: #ffffff; padding: 30px 20px; text-align: center; border-bottom: 3px solid ${BRAND_COLOR};">
        ${logoHtml}
        <h2 style="color: #222222; margin: 0;">Nice! You just got an order!</h2>
        <p style="margin: 10px 0; font-size: 14px; color: #444444;">An order has been placed on your site by ${customerName}.</p>
        <h3 style="background: yellow; color: black; display: inline-block; padding: 5px 10px; margin: 10px 0;">Order #${order._id}</h3><br />
        <a href="https://pavithra-jewel-dashboard.vercel.app/orders/Orders/OrderDetails/${order._id}" style="display: inline-block; background: ${BRAND_COLOR}; border: 1px solid ${BRAND_COLOR}; padding: 10px 20px; color: #ffffff; text-decoration: none; margin-top: 10px;">View order</a>
      </div>

      <div style="padding: 20px;">
        <h3 style="border-bottom: 1px solid #dddddd; padding-bottom: 5px; color: #222222;">Order Summary</h3>
        <p style="color: #555555; font-size: 13px;"><strong>Order #:</strong> ${order._id}</p>
        <p style="color: #555555; font-size: 13px;"><strong>Total cost:</strong> ₹${order.grandTotal}</p>
        <p style="color: #555555; font-size: 13px;"><strong>Payment status:</strong> ${order.payment?.status || '-'}</p>
        <p style="color: #555555; font-size: 13px;"><strong>Payment method:</strong> ${order.payment?.method || '-'}</p>
        ${order.payment?.status === 'Ad Paid' ? `
            <p style="color: #555555; font-size: 13px;"><strong>Advance Paid:</strong> ₹${order.advancePaid}</p>
            <p style="color: #555555; font-size: 13px;"><strong>Pending Amount:</strong> ₹${order.pendingAmount}</p>
          ` : ''}

        <hr style="border: none; border-top: 1px solid #dddddd;" />

      <div style="display: flex; justify-content: space-between; flex-wrap: wrap;">
        <div style="width: 48%;">
          <h4 style="color: #222222;">Billing Address</h4>
          <p style="color: #555555; font-size: 13px;">
            ${order.billingAddress?.firstName} ${order.billingAddress?.lastName}<br />
            ${order.billingAddress?.streetAddress}<br />
            ${order.billingAddress?.city}, ${order.billingAddress?.state}, ${order.billingAddress?.country} ${order.billingAddress?.pincode}<br />
            ${order.billingAddress?.phone}<br />
            <a href="mailto:${order.billingAddress?.email}" style="color: #1e90ff;">
              ${order.billingAddress?.email}
            </a>
          </p>
        </div>

        <div style="width: 48%;">
          <h4 style="color: #222222;">Shipping Address</h4>
          <p style="color: #555555; font-size: 13px;">
            ${order.shippingAddress?.firstName} ${order.shippingAddress?.lastName}<br />
            ${order.shippingAddress?.streetAddress}<br />
            ${order.shippingAddress?.city}, ${order.shippingAddress?.state}, ${order.shippingAddress?.country} ${order.shippingAddress?.pincode}<br />
            ${order.shippingAddress?.phone}<br />
            Delivery Method: Free Shipping (3–5 days)
          </p>
        </div>
      </div>

        <hr style="border: none; border-top: 1px solid #dddddd;" />

        <h3 style="color: #222222;">Order Details</h3>
        <table style="width: 100%;" cellpadding="5" cellspacing="0">
          <tr style="color: #555555; font-size: 13px;">
            <th style="text-align: left;">Item</th>
            <th style="text-align: left;">Qty</th>
            <th style="text-align: left;">Total</th>
          </tr>
          ${productsHtml}
          <tr style="color: #555555; font-size: 13px;">
            <td style="text-align: left;">Shipping:</td>
            <td style="text-align: left;">₹0.00</td>
          </tr>
          <tr style="color: #555555; font-size: 13px;">
            <td style="text-align: left;">Total:</td>
            <td style="text-align: left;">₹${order.grandTotal}</td>
          </tr>
        </table>

              <hr style="border: none; border-top: 1px solid #dddddd;" />

      <!-- Footer -->
      <p style="color: #777777; font-size: 12px; text-align: center;">
    This is an automated email generated by the system.<br />
  Please review and process the order from the admin dashboard.
      </p>
      </div>
    </div>
  </body>
      `;

    const userHtml = `
<body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #ffffff; color: #222222;">
  <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; overflow: hidden;">
    
    <!-- Header -->
    <div style="background-color: #ffffff; padding: 30px 20px; text-align: center; border-bottom: 3px solid ${BRAND_COLOR};">
      ${logoHtml}
      <h2 style="color: #222222; margin: 0;">Congratulations 🎉</h2>
      <p style="margin: 10px 0; font-size: 14px; color: #444444;">
        Your order has been successfully confirmed.
      </p>
      <h3 style="background: yellow; color: black; display: inline-block; padding: 5px 10px; margin: 10px 0;">
        Order #${order._id}
      </h3>
      <p style="margin-top: 10px; font-size: 13px; color: #444444;">
        Hi ${customerName}, thank you for shopping with us!
      </p>
    </div>

    <!-- Body -->
    <div style="padding: 20px;">
      
      <h3 style="border-bottom: 1px solid #dddddd; padding-bottom: 5px; color: #222222;">
        Order Summary
      </h3>

      <p style="color: #555555; font-size: 13px;">
        <strong>Order Number:</strong> ${order._id}
      </p>
      <p style="color: #555555; font-size: 13px;">
        <strong>Total Amount:</strong> ₹${order.grandTotal}
      </p>
      <p style="color: #555555; font-size: 13px;">
        <strong>Payment Status:</strong> ${order.payment?.status || '-'}
      </p>
      <p style="color: #555555; font-size: 13px;">
        <strong>Payment Method:</strong> ${order.payment?.method || '-'}
      </p>

      ${order.payment?.status === 'Ad Paid'
        ? `
        <p style="color: #555555; font-size: 13px;">
          <strong>Advance Paid:</strong> ₹${order.advancePaid}
        </p>
        <p style="color: #555555; font-size: 13px;">
          <strong>Pending Amount:</strong> ₹${order.pendingAmount}
        </p>
      `
        : ''
      }

      <hr style="border: none; border-top: 1px solid #dddddd;" />

      <!-- Addresses -->
      <div style="display: flex; justify-content: space-between; flex-wrap: wrap;">
        <div style="width: 48%;">
          <h4 style="color: #222222;">Billing Address</h4>
          <p style="color: #555555; font-size: 13px;">
            ${order.billingAddress?.firstName} ${order.billingAddress?.lastName}<br />
            ${order.billingAddress?.streetAddress}<br />
            ${order.billingAddress?.city}, ${order.billingAddress?.state}, ${order.billingAddress?.country} ${order.billingAddress?.pincode}<br />
            ${order.billingAddress?.phone}<br />
            <a href="mailto:${order.billingAddress?.email}" style="color: #1e90ff;">
              ${order.billingAddress?.email}
            </a>
          </p>
        </div>

        <div style="width: 48%;">
          <h4 style="color: #222222;">Shipping Address</h4>
          <p style="color: #555555; font-size: 13px;">
            ${order.shippingAddress?.firstName} ${order.shippingAddress?.lastName}<br />
            ${order.shippingAddress?.streetAddress}<br />
            ${order.shippingAddress?.city}, ${order.shippingAddress?.state}, ${order.shippingAddress?.country} ${order.shippingAddress?.pincode}<br />
            ${order.shippingAddress?.phone}<br />
            Delivery Method: Free Shipping (3–5 days)
          </p>
        </div>
      </div>

      <hr style="border: none; border-top: 1px solid #dddddd;" />

      <!-- Products -->
      <h3 style="color: #222222;">Order Details</h3>
      <table style="width: 100%;" cellpadding="5" cellspacing="0">
        <tr style="color: #555555; font-size: 13px;">
          <th style="text-align: left;">Item</th>
          <th style="text-align: left;">Qty</th>
          <th style="text-align: left;">Total</th>
        </tr>

        ${productsHtml}

        <tr style="color: #555555; font-size: 13px;">
          <td style="text-align: left;">Shipping</td>
          <td></td>
          <td style="text-align: left;">₹0.00</td>
        </tr>

        <tr style="color: #555555; font-size: 13px; font-weight: bold;">
          <td style="text-align: left;">Grand Total</td>
          <td></td>
          <td style="text-align: left;">₹${order.grandTotal}</td>
        </tr>
      </table>

      <hr style="border: none; border-top: 1px solid #dddddd;" />

      <!-- Footer -->
      <p style="color: #777777; font-size: 12px; text-align: center;">
        We’ll notify you once your order is shipped.<br />
        Thank you for choosing us 💙
      </p>
    </div>
  </div>
</body>
      `;

    const adminEmail = "pavithrajewels916@gmail.com";
    const adminSubject = 'New Order Confirmation';
    const userSubject = 'Congratulations! Your Order Is Confirmed 🎉';

    const billingEmail = order?.billingAddress?.email;
    const shippingEmail = order?.shippingAddress?.email;

    const emailSet = new Set([billingEmail, shippingEmail].filter(Boolean).map(e => e.trim().toLowerCase()));
    const recipients = Array.from(emailSet);

    await sendEmail({
      to: adminEmail,
      subject: adminSubject,
      html: adminHtml,
    });

    for (const email of recipients) {
      await sendEmail({
        to: email,
        subject: userSubject,
        html: userHtml,
      });
    }

    return true;

  } catch (error) {
    console.error("Confirmation email failed:", error.message);
    return false;
  }
};