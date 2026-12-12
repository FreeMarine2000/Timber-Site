import logging

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)

CURRENCY_SYMBOLS = {"USD": "$", "INR": "₹"}


def send_order_received_email(order):
    """Email the customer (and optionally the shop) that an order arrived.

    Never raises: a mail outage must not lose an order that is already saved.
    Returns True when the message was handed to the mail backend.
    """
    if not order.email:
        return False
    payload = order.payload if isinstance(order.payload, dict) else {}
    context = {
        "order": order,
        "items": payload.get("items", []),
        "symbol": CURRENCY_SYMBOLS.get(order.currency, ""),
        "site_name": settings.SITE_NAME,
        "order_url": f"{settings.FRONTEND_URL}/order-confirmation?ref={order.reference}",
    }
    try:
        message = EmailMultiAlternatives(
            subject=f"{settings.SITE_NAME}: we received your order {str(order.reference)[:8].upper()}",
            body=render_to_string("emails/order_received.txt", context),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[order.email],
            bcc=[settings.ORDER_NOTIFY_EMAIL] if settings.ORDER_NOTIFY_EMAIL else None,
        )
        message.attach_alternative(render_to_string("emails/order_received.html", context), "text/html")
        message.send()
        return True
    except Exception:
        logger.exception("Could not send order email for %s", order.reference)
        return False


def send_account_email(user, subject, template, link, **extra):
    """Email an account holder a link (password reset, email verification).

    Never raises; returns True when the message was handed to the mail backend.
    """
    context = {
        "name": user.first_name or user.email,
        "site_name": settings.SITE_NAME,
        "link": link,
        **extra,
    }
    try:
        message = EmailMultiAlternatives(
            subject=f"{settings.SITE_NAME}: {subject}",
            body=render_to_string(f"emails/{template}.txt", context),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[user.email],
        )
        message.attach_alternative(render_to_string(f"emails/{template}.html", context), "text/html")
        message.send()
        return True
    except Exception:
        logger.exception("Could not send %s email to user %s", template, user.pk)
        return False


# What the customer is told for each status change (received has its own email).
STATUS_MESSAGES = {
    "confirmed": ("Your order is confirmed",
                  "we have checked stock and confirmed your order. We will be in touch about payment and delivery."),
    "ready": ("Your order is ready",
              "your timber is cut and ready. We will contact you to arrange delivery or collection."),
    "completed": ("Your order is complete",
                  "your order is complete. Thank you for buying from us."),
    "cancelled": ("Your order has been cancelled",
                  "your order has been cancelled. If you have already paid, we will arrange a refund. "
                  "Reply to this email if this is unexpected."),
}


def send_order_status_email(change):
    """Tell the customer their order changed status. Never raises.

    Returns True when the message was handed to the mail backend.
    """
    order = change.order
    text = STATUS_MESSAGES.get(change.to_status)
    if not order.email or not text:
        return False
    headline, message = text
    context = {
        "order": order,
        "headline": headline,
        "message": message,
        "note": change.note,
        "site_name": settings.SITE_NAME,
        "order_url": f"{settings.FRONTEND_URL}/order-confirmation?ref={order.reference}",
    }
    try:
        email = EmailMultiAlternatives(
            subject=f"{settings.SITE_NAME}: {headline.lower()} ({str(order.reference)[:8].upper()})",
            body=render_to_string("emails/order_status.txt", context),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[order.email],
            bcc=[settings.ORDER_NOTIFY_EMAIL] if settings.ORDER_NOTIFY_EMAIL else None,
        )
        email.attach_alternative(render_to_string("emails/order_status.html", context), "text/html")
        email.send()
        return True
    except Exception:
        logger.exception("Could not send %s email for %s", change.to_status, order.reference)
        return False
