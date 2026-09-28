/*
 * ADAPT: this is the ONLY file that must be filled from your existing
 * Razorpay/HDFC order creation code. Copy (do not edit the original) the logic
 * that turns the user's cart into order fields, and return them here.
 *
 * Must return an object with the same fields your Order schema uses:
 * { products, orderType, billingAddress, shippingAddress, goldRate18k,
 *   goldRate22k, total, couponCode, discount, subTotal, shippingRate, gst,
 *   grandTotal, advancePaid, pendingAmount, ... }
 *
 * ALSO return `amountPayableNow`: the amount the customer must transfer now
 * (advance or full), computed on the server. The controller strips it out and
 * stores it as bankTransfer.amountExpected.
 *
 * Amounts MUST be computed on the server, never taken from the client.
 */
export async function buildOrderFromCart(req) {
    // const { items, addressId } = req.body;   // items arrive as JSON string (multipart)
    throw new Error("buildOrderFromCart not implemented: copy from your existing order controller");
}