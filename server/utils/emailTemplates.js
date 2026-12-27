const env = require('../config/env');

const COLORS = Object.freeze({
  bg: '#FAF7F2',
  primary: '#C99A9E',
  secondary: '#EADBD5',
  text: '#292725',
  accent: '#9A7865',
  white: '#FFFFFF',
});

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));

const formatMoney = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

const formatPaymentNote = (order) => {
  const method = order.paymentMethod || 'COD';
  const status = order.paymentStatus || 'Pending';
  if (status === 'Paid') {
    return `${method} (Payment verified: Paid)`;
  }
  if (status === 'Refunded') {
    return `${method} (Status: Refunded)`;
  }
  if (status === 'Failed') {
    return `${method} (Status: Failed — payment not completed)`;
  }
  return `${method} (Status: Pending — payment not yet verified)`;
};

const wrapLayout = ({ title, preheader, bodyHtml }) => {
  const logoHtml = env.email.logoUrl
    ? `<img src="${esc(env.email.logoUrl)}" alt="MAA BETI" width="44" height="44" style="display:block;margin:0 auto 8px;border-radius:50%;">`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.bg};color:${COLORS.text};font-family:Inter,Arial,sans-serif;line-height:1.6;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader || title)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${COLORS.bg};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:${COLORS.white};border:1px solid ${COLORS.secondary};border-radius:8px;overflow:hidden;">
          <tr>
            <td align="center" style="background:${COLORS.secondary};padding:20px 24px;">
              ${logoHtml}
              <h1 style="margin:0;font-family:'Playfair Display',Georgia,serif;font-size:24px;letter-spacing:2px;color:${COLORS.text};">MAA BETI</h1>
              <p style="margin:4px 0 0;font-size:12px;color:${COLORS.accent};letter-spacing:1px;text-transform:uppercase;">Fashion Made With Love</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td align="center" style="background:${COLORS.bg};border-top:1px solid ${COLORS.secondary};padding:16px 24px;font-size:12px;color:${COLORS.accent};">
              <p style="margin:0;">© ${new Date().getFullYear()} MAA BETI. All rights reserved.</p>
              <p style="margin:4px 0 0;">This is an automated message regarding your account or order.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const renderOrderItemsHtml = (orderItems = []) => {
  const rows = orderItems
    .map(
      (item) => `<tr>
        <td style="padding:10px 8px;border-bottom:1px solid ${COLORS.secondary};font-size:14px;">
          <strong>${esc(item.name)}</strong><br>
          <span style="font-size:12px;color:${COLORS.accent};">Size ${esc(item.selectedSize)} · ${esc(item.selectedColor)}</span>
        </td>
        <td align="center" style="padding:10px 8px;border-bottom:1px solid ${COLORS.secondary};font-size:14px;">${Number(item.quantity)}</td>
        <td align="right" style="padding:10px 8px;border-bottom:1px solid ${COLORS.secondary};font-size:14px;">${formatMoney(item.price)}</td>
        <td align="right" style="padding:10px 8px;border-bottom:1px solid ${COLORS.secondary};font-size:14px;"><strong>${formatMoney(Number(item.price) * Number(item.quantity))}</strong></td>
      </tr>`
    )
    .join('');

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:16px 0;">
    <thead>
      <tr style="background:${COLORS.bg};">
        <th align="left" style="padding:8px;font-size:12px;color:${COLORS.accent};border-bottom:1px solid ${COLORS.secondary};">Product</th>
        <th align="center" style="padding:8px;font-size:12px;color:${COLORS.accent};border-bottom:1px solid ${COLORS.secondary};">Qty</th>
        <th align="right" style="padding:8px;font-size:12px;color:${COLORS.accent};border-bottom:1px solid ${COLORS.secondary};">Price</th>
        <th align="right" style="padding:8px;font-size:12px;color:${COLORS.accent};border-bottom:1px solid ${COLORS.secondary};">Subtotal</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
};

const renderOrderItemsText = (orderItems = []) =>
  orderItems
    .map(
      (item) =>
        `- ${item.name} (${item.selectedSize}, ${item.selectedColor}) x ${item.quantity} @ ${formatMoney(item.price)} = ${formatMoney(Number(item.price) * Number(item.quantity))}`
    )
    .join('\n');

const renderOrderTotalsHtml = (order) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:12px 0 18px;font-size:14px;">
  <tr><td style="padding:4px 0;">Subtotal</td><td align="right">${formatMoney(order.subtotal)}</td></tr>
  ${order.discountAmount > 0 ? `<tr><td style="padding:4px 0;">Discount${order.couponCode ? ` (${esc(order.couponCode)})` : ''}</td><td align="right">− ${formatMoney(order.discountAmount)}</td></tr>` : ''}
  <tr><td style="padding:4px 0;">Delivery</td><td align="right">${order.shippingAmount ? formatMoney(order.shippingAmount) : 'Free'}</td></tr>
  <tr><td style="padding:8px 0 0;border-top:1px solid ${COLORS.secondary};font-weight:700;font-size:16px;">Total</td><td align="right" style="padding:8px 0 0;border-top:1px solid ${COLORS.secondary};font-weight:700;font-size:16px;">${formatMoney(order.totalAmount)}</td></tr>
</table>`;

const renderAddressHtml = (addr = {}) => `
  <div style="background:${COLORS.bg};border:1px solid ${COLORS.secondary};border-radius:6px;padding:12px 14px;font-size:13px;margin:12px 0;">
    <strong style="color:${COLORS.accent};display:block;margin-bottom:4px;">Shipping Address</strong>
    ${esc(addr.fullName)}<br>
    ${esc(addr.address)}<br>
    ${esc(addr.city)}, ${esc(addr.state)} ${esc(addr.pincode)}<br>
    Phone: ${esc(addr.phone)}
  </div>`;

const renderAddressText = (addr = {}) =>
  `Shipping Address:\n${addr.fullName}\n${addr.address}\n${addr.city}, ${addr.state} ${addr.pincode}\nPhone: ${addr.phone}`;

const welcomeEmailTemplate = ({ name, clientUrl = env.email.clientUrl }) => {
  const shopUrl = `${clientUrl}/shop.html`;
  const subject = 'Welcome to MAA BETI — Fashion Made With Love';
  const html = wrapLayout({
    title: subject,
    preheader: `Welcome, ${name}! Your MAA BETI account is ready.`,
    bodyHtml: `
      <h2 style="margin:0 0 12px;font-family:'Playfair Display',Georgia,serif;font-size:22px;color:${COLORS.text};">Welcome, ${esc(name)}!</h2>
      <p style="margin:0 0 12px;">Thank you for creating an account with <strong>MAA BETI</strong>. We are delighted to have you with us.</p>
      <p style="margin:0 0 20px;">Explore our latest kurtis, anarkalis, dresses, co-ord sets, and festive edits — crafted to celebrate you.</p>
      <p style="margin:0 0 20px;"><a href="${esc(shopUrl)}" style="display:inline-block;background:${COLORS.primary};color:${COLORS.text};text-decoration:none;padding:11px 22px;border-radius:4px;font-weight:600;">Start Shopping</a></p>
      <p style="margin:0;font-size:13px;color:${COLORS.accent};">If you did not create this account, please ignore this email.</p>
    `,
  });

  const text = [
    `Welcome to MAA BETI, ${name}!`,
    '',
    'Thank you for creating an account with MAA BETI.',
    `Explore our collection: ${shopUrl}`,
    '',
    'If you did not create this account, please ignore this email.',
  ].join('\n');

  return { subject, html, text };
};

const orderConfirmationTemplate = ({ order, clientUrl = env.email.clientUrl }) => {
  const ordersUrl = `${clientUrl}/orders.html`;
  const paymentNote = formatPaymentNote(order);
  const subject = `Order Confirmed: ${order.orderNumber} | MAA BETI`;

  const html = wrapLayout({
    title: subject,
    preheader: `Your order ${order.orderNumber} for ${formatMoney(order.totalAmount)} has been placed.`,
    bodyHtml: `
      <h2 style="margin:0 0 12px;font-family:'Playfair Display',Georgia,serif;font-size:22px;color:${COLORS.text};">Thank you for your order!</h2>
      <p style="margin:0 0 8px;">Your order <strong>${esc(order.orderNumber)}</strong> has been received and is currently <strong>${esc(order.orderStatus)}</strong>.</p>
      <p style="margin:0 0 12px;font-size:13px;color:${COLORS.accent};">Payment: <strong>${esc(paymentNote)}</strong></p>
      ${renderOrderItemsHtml(order.orderItems)}
      ${renderOrderTotalsHtml(order)}
      ${renderAddressHtml(order.shippingAddress)}
      <p style="margin:20px 0 0;"><a href="${esc(ordersUrl)}" style="display:inline-block;background:${COLORS.primary};color:${COLORS.text};text-decoration:none;padding:11px 22px;border-radius:4px;font-weight:600;">View My Orders</a></p>
    `,
  });

  const text = [
    `Thank you for your order with MAA BETI!`,
    `Order ID: ${order.orderNumber}`,
    `Order Status: ${order.orderStatus}`,
    `Payment: ${paymentNote}`,
    '',
    'Items:',
    renderOrderItemsText(order.orderItems),
    '',
    `Subtotal: ${formatMoney(order.subtotal)}`,
    order.discountAmount > 0
      ? `Discount${order.couponCode ? ` (${order.couponCode})` : ''}: -${formatMoney(order.discountAmount)}`
      : null,
    `Delivery: ${order.shippingAmount ? formatMoney(order.shippingAmount) : 'Free'}`,
    `Total: ${formatMoney(order.totalAmount)}`,
    '',
    renderAddressText(order.shippingAddress),
    '',
    `Track your order: ${ordersUrl}`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { subject, html, text };
};

const STATUS_MESSAGES = Object.freeze({
  Processing: 'Good news — we are currently preparing your order for dispatch.',
  Shipped: 'Your order is on the way! It has been shipped from our warehouse.',
  Delivered: 'Your order has been delivered. We hope you love your MAA BETI pieces!',
  Cancelled: 'Your order has been cancelled. Any reserved stock has been restored.',
});

const orderStatusUpdateTemplate = ({ order, clientUrl = env.email.clientUrl }) => {
  const ordersUrl = `${clientUrl}/orders.html`;
  const paymentNote = formatPaymentNote(order);
  const statusLine = STATUS_MESSAGES[order.orderStatus] || `Your order status is now ${order.orderStatus}.`;
  const subject = `Order ${order.orderNumber} — ${order.orderStatus} | MAA BETI`;

  const html = wrapLayout({
    title: subject,
    preheader: `Order ${order.orderNumber} status updated to ${order.orderStatus}.`,
    bodyHtml: `
      <h2 style="margin:0 0 12px;font-family:'Playfair Display',Georgia,serif;font-size:22px;color:${COLORS.text};">Order Status Update: ${esc(order.orderStatus)}</h2>
      <p style="margin:0 0 8px;">${esc(statusLine)}</p>
      <p style="margin:0 0 4px;">Order ID: <strong>${esc(order.orderNumber)}</strong></p>
      <p style="margin:0 0 12px;font-size:13px;color:${COLORS.accent};">Payment: <strong>${esc(paymentNote)}</strong></p>
      ${order.orderStatus === 'Cancelled' && order.cancellationReason ? `<p style="margin:0 0 12px;font-size:13px;">Reason: ${esc(order.cancellationReason)}</p>` : ''}
      ${renderOrderItemsHtml(order.orderItems)}
      ${renderOrderTotalsHtml(order)}
      ${renderAddressHtml(order.shippingAddress)}
      <p style="margin:20px 0 0;"><a href="${esc(ordersUrl)}" style="display:inline-block;background:${COLORS.primary};color:${COLORS.text};text-decoration:none;padding:11px 22px;border-radius:4px;font-weight:600;">View My Orders</a></p>
    `,
  });

  const text = [
    `Order Status Update: ${order.orderStatus}`,
    statusLine,
    `Order ID: ${order.orderNumber}`,
    `Payment: ${paymentNote}`,
    order.orderStatus === 'Cancelled' && order.cancellationReason
      ? `Reason: ${order.cancellationReason}`
      : null,
    '',
    'Items:',
    renderOrderItemsText(order.orderItems),
    '',
    `Total: ${formatMoney(order.totalAmount)}`,
    '',
    renderAddressText(order.shippingAddress),
    '',
    `View orders: ${ordersUrl}`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { subject, html, text };
};

const passwordResetTemplate = ({
  name,
  resetToken,
  expiresMinutes = 15,
  clientUrl = env.email.clientUrl,
}) => {
  const loginUrl = `${clientUrl}/login.html`;
  const subject = 'Password Reset Request | MAA BETI';

  const html = wrapLayout({
    title: subject,
    preheader: `Reset your MAA BETI password (expires in ${expiresMinutes} minutes).`,
    bodyHtml: `
      <h2 style="margin:0 0 12px;font-family:'Playfair Display',Georgia,serif;font-size:22px;color:${COLORS.text};">Reset Your Password</h2>
      <p style="margin:0 0 12px;">Hello ${esc(name || 'Customer')},</p>
      <p style="margin:0 0 12px;">We received a request to reset the password for your MAA BETI account. Use the reset token below within <strong>${expiresMinutes} minutes</strong>:</p>
      <div style="background:${COLORS.bg};border:1px solid ${COLORS.secondary};border-radius:6px;padding:12px 14px;font-family:monospace;font-size:13px;word-break:break-all;margin:14px 0;">
        ${esc(resetToken)}
      </div>
      <p style="margin:0 0 18px;"><a href="${esc(loginUrl)}" style="display:inline-block;background:${COLORS.primary};color:${COLORS.text};text-decoration:none;padding:11px 22px;border-radius:4px;font-weight:600;">Go to Login Page</a></p>
      <p style="margin:0;font-size:13px;color:${COLORS.accent};">If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.</p>
    `,
  });

  const text = [
    `Hello ${name || 'Customer'},`,
    '',
    `We received a request to reset your MAA BETI password.`,
    `Use this token within ${expiresMinutes} minutes:`,
    '',
    resetToken,
    '',
    `Login page: ${loginUrl}`,
    '',
    'If you did not request a password reset, please ignore this email.',
  ].join('\n');

  return { subject, html, text };
};

module.exports = {
  welcomeEmailTemplate,
  orderConfirmationTemplate,
  orderStatusUpdateTemplate,
  passwordResetTemplate,
};
