// [SERVER] models/commonModel/orderModel.js
import mongoose, { model, Schema } from "mongoose"
import getNextSequenceValue from "../../utils/getSequence.js";

const addressSchema = new mongoose.Schema({

    firstName: { type: String },
    lastName: { type: String },
    country: { type: String },
    companyName: { type: String },
    streetAddress: { type: String },
    landmark: { type: String },
    unit: { type: String },
    city: { type: String },
    state: { type: String },
    pincode: { type: Number },
    phone: { type: String },
    email: { type: String }
});

const orderSchema = new Schema({
    _id: {
        type: Number
    },
    userId: {
        type: Schema.Types.ObjectId,
        ref: "User"
    },
    hdfc_order_id: {
        type: String,
    },
    new_hdfc_order_id: {
        type: String
    },
    status: {
        type: String,
        enum: ['PENDING', 'CHARGED'],
        default: 'PENDING',
        required: true,
    },
    panImage: { type: String },
    panNumber: { type: String },
    gstIN: { type: String },
    companyName: { type: String },
    products: [
        {
            productId: {
                type: Number,
                ref: "Product"
            },
            productName: {
                type: String,
            },
            quantity: {
                type: Number
            },
            totalPrice: {
                type: Number
            },
            sellingPrice: {
                type: Number
            },
            discount: {
                type: Number
            },
            orderType: {
                type: String,
                enum: ['Made to orders', 'Ready to ship orders']
            },
            totalWeight: {
                type: Number
            },
            stoneCharges: {
                type: Number
            },
            makingCharges: {
                type: Number
            },
            gst: {
                type: Number
            },
            status: {
                type: [
                    {
                        name: {
                            type: String,
                            enum: [
                                "NEW", "PROCESSING", "SHIPPED", "DELIVERED", "CONFIRMED", "READY TO SHIP",
                                "NEW ORDER PLACED", "50% ADVANCE PAID", "PRODUCT READY",
                                "FULL PAYMENT RECEIVED", "OUT FOR DELIVERY", "CANCELLED"
                            ],
                            default: "NEW"
                        },
                        date: {
                            type: Date,
                            // CHANGE: was Date.now() (evaluated once when the server started,
                            // so every status got the server start time). Now evaluated per entry.
                            default: Date.now
                        }
                    }
                ],
                // CHANGE: same fix, a function so the date is the order's creation time
                default: () => [{ name: "NEW", date: new Date() }]
            },
            adPaymentAmount: {
                type: Number
            },
            selectedPaymentType: {
                type: String
            },
            extraWeight: {
                type: String
            },
            pendingAmount: {
                type: Number
            },
            weigthStatus: {
                type: String,
                enum: ['INCREASED', 'DECREASED']
            },
            customerNote: {
                type: String
            },
        }
    ],

    orderType: {
        type: String,
        enum: ['Made to orders', 'Ready to ship orders']
    },

    billingAddress: addressSchema,
    shippingAddress: addressSchema,
    payment: {
        id: {
            type: String
        },
        type: {
            type: String
        },
        status: {
            type: String,
            // CHANGE: added 'Pending' and 'Failed' (existing values kept)
            enum: ['Pending', 'Failed', 'Ad Paid', 'Fully Paid'],
            // CHANGE: a new order is unpaid until the payment gateway confirms it
            default: 'Pending'
        },
        // CHANGE: what the customer chose at checkout. Applied to `status`
        // only after HDFC reports CHARGED.
        requestedStatus: {
            type: String,
            enum: ['Ad Paid', 'Fully Paid'],
            default: 'Fully Paid'
        },
        method: {
            type: String,
            // CHANGE: added 'BANK_TRANSFER'
            enum: ['RAZORPAY', 'HDFC', 'BANK_TRANSFER']
        }

    },
    goldRate18k: {
        type: Number,
    },
    goldRate22k: {
        type: Number,
    },
    total: {
        type: Number
    },
    couponCode: {
        type: String
    },
    discount: {
        type: Number
    },
    subTotal: {
        type: Number
    },
    shippingRate: {
        type: Number
    },
    gst: {
        type: Number
    },
    grandTotal: {
        type: Number
    },
    advancePaid: {
        type: Number
    },
    weigthStatus: {
        type: String,
        enum: ['INCREASED', 'DECREASED']
    },
    extraWeight: {
        type: String
    },
    pendingAmount: {
        type: Number
    },
    customerNote: {
        type: String
    },

    isMutlipleOrder: {
        type: Boolean,
        default: false
    },

    isTrashed: {
        type: Boolean,
        default: false
    },
    paidAmount: {
        type: Number,
    },

    // CHANGE: new optional block, only present on bank-transfer orders
    bankTransfer: {
        verificationStatus: {
            type: String,
            enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED']
        },
        amountExpected: { type: Number },
        amountReceived: { type: Number },
        receiptUrl: { type: String },
        referenceNumber: { type: String },
        remarks: { type: String },
        submittedAt: { type: Date },
        verifiedBy: { type: Schema.Types.ObjectId },
        verifiedAt: { type: Date },
        rejectionReason: { type: String },
        history: [
            {
                receiptUrl: String,
                referenceNumber: String,
                submittedAt: Date,
                rejectionReason: String
            }
        ]
    }

}, { timestamps: true })


orderSchema.pre("save", async function (next) {
    if (this.isNew) {
        this._id = await getNextSequenceValue("ORDER")
    }

    next();
})

// CHANGE: one reference number can only be used on one order.
// Partial index: existing orders (no bankTransfer.referenceNumber) are ignored.
orderSchema.index(
    { 'bankTransfer.referenceNumber': 1 },
    { unique: true, partialFilterExpression: { 'bankTransfer.referenceNumber': { $type: 'string' } } }
);

// CHANGE: plain (non-unique) indexes; the HDFC callbacks look orders up by these ids
orderSchema.index({ hdfc_order_id: 1 });
orderSchema.index({ new_hdfc_order_id: 1 });

const Order = mongoose.model('Order', orderSchema)
export default Order