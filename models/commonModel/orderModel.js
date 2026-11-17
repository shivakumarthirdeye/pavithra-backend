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

    // International checkout driving licence details
    dlImage: { type: String },
    dlNumber: { type: String },
    dlFileName: { type: String },
    dlFileType: { type: String },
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
                            default: Date.now()
                        }
                    }
                ],
                default: [{ name: "NEW", date: Date.now() }]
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
            enum: ['Ad Paid', 'Fully Paid']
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
    // Bank transfer details
    bankTransfer: {
        verificationStatus: {
            type: String,
            enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED']
        },

        // Currency in which the customer makes the transfer
        currency: {
            type: String,
            default: 'INR'
        },

        // Expected amount in the selected transfer currency (INR, USD, etc.)
        amountExpected: {
            type: Number
        },

        // Original expected order payment amount in INR
        amountExpectedINR: {
            type: Number
        },

        // Exchange rate used when calculating the transfer amount
        exchangeRate: {
            type: Number
        },

        // Date and time when the exchange rate was recorded
        exchangeRateDate: {
            type: Date
        },

        // Actual amount received in the transfer currency
        amountReceived: {
            type: Number
        },

        // INR equivalent of the amount received
        amountReceivedINR: {
            type: Number
        },

        receiptUrl: {
            type: String
        },

        referenceNumber: {
            type: String
        },

        remarks: {
            type: String
        },

        submittedAt: {
            type: Date
        },

        verifiedBy: {
            type: Schema.Types.ObjectId
        },

        verifiedAt: {
            type: Date
        },

        rejectionReason: {
            type: String
        },

        history: [
            {
                receiptUrl: {
                    type: String
                },

                referenceNumber: {
                    type: String
                },

                submittedAt: {
                    type: Date
                },

                rejectionReason: {
                    type: String
                }
            }
        ]
    },

    // CHANGE: payments made later against the remaining (pending) amount of
    // THIS order. Bank transfer / international wire entries start as
    // PENDING_VERIFICATION and are approved or rejected by an admin.
    // HDFC / Razorpay entries are added as VERIFIED once the gateway confirms.
    // Existing orders simply have an empty array.
    remainingPayments: [
        {
            method: {
                type: String,
                enum: ['HDFC', 'RAZORPAY', 'BANK_TRANSFER', 'INTERNATIONAL_WIRE']
            },
            amount: {
                type: Number,
                required: true
            },
            receiptUrl: {
                type: String
            },
            referenceNumber: {
                type: String
            },
            remarks: {
                type: String
            },
            reviewNote: {
                type: String
            },
            status: {
                type: String,
                enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED'],
                default: 'PENDING_VERIFICATION'
            },
            submittedAt: {
                type: Date,
                default: Date.now
            },
            reviewedAt: {
                type: Date
            }
        }
    ]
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

const Order = mongoose.model('Order', orderSchema)
export default Order