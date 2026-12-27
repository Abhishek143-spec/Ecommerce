const nodemailer = require('nodemailer');
const env = require('../config/env');
const {
  welcomeEmailTemplate,
  orderConfirmationTemplate,
  orderStatusUpdateTemplate,
  passwordResetTemplate,
} = require('../utils/emailTemplates');

const NOTIFIABLE_ORDER_STATUSES = new Set(['Processing', 'Shipped', 'Delivered', 'Cancelled']);

let cachedTransporter = null;
let overrideTransporter = null;

const isEmailConfigured = () =>
  Boolean(env.email.host && env.email.port && env.email.from);

const getTransporter = () => {
  if (overrideTransporter) return overrideTransporter;
  if (env.email.disabled || !isEmailConfigured()) return null;

  if (!cachedTransporter) {
    const transportOptions = {
      host: env.email.host,
      port: env.email.port,
      secure: env.email.secure,
      connectionTimeout: env.email.connectionTimeoutMs,
      greetingTimeout: env.email.greetingTimeoutMs,
      socketTimeout: env.email.socketTimeoutMs,
    };

    if (env.email.user || env.email.pass) {
      transportOptions.auth = {
        user: env.email.user,
        pass: env.email.pass,
      };
    }

    cachedTransporter = nodemailer.createTransport(transportOptions);
  }

  return cachedTransporter;
};

/**
 * Allows automated tests to plug in a safe local/mock SMTP transporter
 * so no real customer emails are ever sent during testing.
 */
const setTransporterForTesting = (transporter) => {
  overrideTransporter = transporter;
};

const resetTransporter = () => {
  overrideTransporter = null;
  cachedTransporter = null;
};

/**
 * Safely sends an email. Never throws and never crashes the application.
 * Never logs SMTP credentials or sensitive message contents (such as reset tokens).
 */
const sendMail = async ({ to, subject, html, text }) => {
  const recipient = String(to || '').trim().toLowerCase();
  if (!recipient || !/^\S+@\S+\.\S+$/.test(recipient)) {
    return { sent: false, skipped: true, reason: 'Invalid recipient email address.' };
  }

  const transporter = getTransporter();
  if (!transporter) {
    if (!env.email.disabled) {
      console.warn(`[EMAIL] SMTP not configured. Skipped email "${subject}".`);
    }
    return { sent: false, skipped: true, reason: 'SMTP is not configured.' };
  }

  const mailOptions = {
    from: env.email.from || 'MAA BETI <no-reply@maabeti.local>',
    to: recipient,
    subject,
    html,
    text,
  };
  if (env.email.replyTo) {
    mailOptions.replyTo = env.email.replyTo;
  }

  try {
    const info = await transporter.sendMail(mailOptions);
    return { sent: true, messageId: info.messageId || '' };
  } catch (err) {
    console.error(`[EMAIL] Delivery failed for "${subject}": ${err.message}`);
    return { sent: false, skipped: false, error: err.message };
  }
};

const sendWelcomeEmail = async (user) => {
  if (!user || !user.email) return { sent: false, skipped: true };
  const content = welcomeEmailTemplate({ name: user.name });
  return sendMail({ to: user.email, ...content });
};

const sendOrderConfirmationEmail = async (order, recipientEmail) => {
  if (!order || !recipientEmail) return { sent: false, skipped: true };
  const content = orderConfirmationTemplate({ order });
  return sendMail({ to: recipientEmail, ...content });
};

const sendOrderStatusEmail = async (order, recipientEmail, previousStatus) => {
  if (!order || !recipientEmail) return { sent: false, skipped: true };
  // Never send duplicate or unsupported status emails
  if (previousStatus && previousStatus === order.orderStatus) {
    return { sent: false, skipped: true, reason: 'Order status unchanged.' };
  }
  if (!NOTIFIABLE_ORDER_STATUSES.has(order.orderStatus)) {
    return { sent: false, skipped: true, reason: 'Status does not trigger notification.' };
  }

  const content = orderStatusUpdateTemplate({ order });
  return sendMail({ to: recipientEmail, ...content });
};

const sendPasswordResetEmail = async (user, resetToken, expiresMinutes = 15) => {
  if (!user || !user.email || !resetToken) return { sent: false, skipped: true };
  const content = passwordResetTemplate({
    name: user.name,
    resetToken,
    expiresMinutes,
  });
  return sendMail({ to: user.email, ...content });
};

module.exports = {
  isEmailConfigured,
  sendMail,
  sendWelcomeEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusEmail,
  sendPasswordResetEmail,
  setTransporterForTesting,
  resetTransporter,
  NOTIFIABLE_ORDER_STATUSES,
};
