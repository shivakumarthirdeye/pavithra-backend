
// [SERVER] routes/userRoutes.js

import { Router } from "express";

import {
    loginWithPhone,
    register,
    resendOtpForLogin,
    resendOtpForLoginWithEmail,
    resendOtpForRegistration,
    userLogin,
    verifyLoginWithPhone,
    verifyOtpController,
    verifyPhoneOtpController,
    verifyuserLogin
} from "../controller/userController/auth.js";

import { validateUser } from "../middleware/validation/validateuser.js";
import { getAllappearances } from "../controller/commonController/getAllApearences.js";

import {
    fetchCategoryNames,
    getMaximumAmountOfProduct,
    getPopularProducts,
    getProductByCategory,
    getProductdetails,
    getProducts,
    incProductCount
} from "../controller/userController/products.js";

import {
    addToWishList,
    deleteCartItem,
    deleteProductFromwishlist,
    getAllCartList,
    getAllwishList,
    moveToCart,
    resetUnreadCounts,
    updateCartQuantity,
    updateWishList
} from "../controller/userController/wishlistController.js";

import { isUser } from "../middleware/auth.js";

import {
    addShippingAddress,
    addBillingAddress,
    contactUs,
    deleteBillingAddress,
    deleteShippingAddress,
    editShippingAddress,
    editBillingAddress,
    getShippingAddresses,
    getBillingAddresses,
    getUserProfile,
    updateUserProfile,
    verifyEditProfileOtp
} from "../controller/userController/settings.js";

import { searchProducts } from "../controller/userController/searchProductController.js";

import {
    applyCoupon,
    getValidCoupons
} from "../controller/userController/coupons.js";

import {
    getAllorder,
    getPincodeValidation,
    handlePaymentResponse,
    handlePaymentResponseForPendingAmount,
    paymentStepOne,
    paymentStepOneHdfc,
    payPendingAmountHdfc,
    payRemainingprice,
    payRemainingpriceForMultiplleProduct,
    placeOrder,
    saveOrderDraft
} from "../controller/userController/order.js";

import { submitRemainingBankTransfer } from "../controller/commonController/remainingPayment.js";

import { writeReviews } from "../controller/userController/reviews.js";
import { getorderDetails } from "../controller/adminController/orderController.js";
import { getGoldRate } from "../controller/userController/goldRateController.js";

import {
    putPreSignedUrl,
    deleteProfileImage
} from "../config/s3.js";

import { upload } from "../controller/commonController/uploadFile.js";
import { getTermsAndCondition } from "../controller/adminController/termsAndConditionController.js";

import {
    getMyNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    registerFcmToken,
    removeFcmToken
} from "../controller/userController/userNotificationController.js";
const router = Router();


// ======================================================
// ONBOARDING
// ======================================================

router.post('/register', validateUser, register);
router.post('/verify-otp', verifyOtpController);
router.post('/verify-phone-otp', verifyPhoneOtpController);
router.post('/resendOtpForRegistration', resendOtpForRegistration);


// ======================================================
// SEARCH
// ======================================================

router.get('/searchproduct', searchProducts);


// ======================================================
// UTILS
// ======================================================

router.post("/uploadFile", isUser, upload);
router.post("/get-put-url", isUser, putPreSignedUrl);
router.delete("/delete-profile-image", isUser, deleteProfileImage);


// ======================================================
// LOGIN (EMAIL)
// ======================================================

router.post('/login', userLogin);
router.post('/verifyLogin', verifyuserLogin);
router.post('/resendOtpForLoginWithEmail', resendOtpForLoginWithEmail);


// ======================================================
// LOGIN WITH PHONE
// ======================================================

router.post('/loginWithPhone', loginWithPhone);
router.post('/verifyLoginWithPhone', verifyLoginWithPhone);
router.post('/resendOtpForLogin', resendOtpForLogin);


// ======================================================
// APPEARANCES
// ======================================================

router.get('/appearances/getAllAppearances', getAllappearances);


// ======================================================
// PRODUCTS
// ======================================================

router.get('/product/getproductbycategory/:id', getProductByCategory);
router.get('/product/getproductbyid/:id', getProductdetails);
router.get('/products', getProducts);
router.post("/product/inc-count/:id", incProductCount);
router.get("/product/get-popular-products", getPopularProducts);
router.get('/get-max-product-price', getMaximumAmountOfProduct);


// ======================================================
// WISHLIST
// ======================================================

router.post('/wishlist', isUser, addToWishList);
router.get('/wishlist', isUser, getAllwishList);
router.put('/wishlist', isUser, updateWishList);
router.delete('/wishlist/:id', isUser, deleteProductFromwishlist);
router.put('/resetUnreadCounts', isUser, resetUnreadCounts);


// ======================================================
// CART
// ======================================================

router.post('/cart', isUser, moveToCart);
router.get('/cart', isUser, getAllCartList);
router.put('/cart', isUser, updateCartQuantity);
router.delete('/cart/:id', isUser, deleteCartItem);


// ======================================================
// COUPONS
// ======================================================

router.get('/getallcoupons', isUser, getValidCoupons);
router.post('/applycoupons', isUser, applyCoupon);


// ======================================================
// PLACE ORDER
// ======================================================

router.post('/paymentStepOne', isUser, paymentStepOne);
router.post('/paymentStepOneHdfc', isUser, paymentStepOneHdfc);
router.post("/handlePaymentResponse", handlePaymentResponse);

router.post("/saveOrderDraft", isUser, saveOrderDraft);
router.post('/placeOrder', isUser, placeOrder);
router.post('/payRemainingprice', isUser, payRemainingprice);
router.post('/payPendingAmountHdfc', isUser, payPendingAmountHdfc);
router.post("/handlePaymentResponseForPendingAmount", handlePaymentResponseForPendingAmount);
router.post('/payRemainingpriceForMultiplleProduct', isUser, payRemainingpriceForMultiplleProduct);

// Remaining amount via bank transfer / international wire
router.post('/orders/:id/remaining-payment/bank-transfer', isUser, submitRemainingBankTransfer);


// ======================================================
// SETTINGS
// ======================================================

router.get('/userprofile', isUser, getUserProfile);
router.put('/updateProfile', isUser, updateUserProfile);
router.post('/verifyEditProfileOtp', isUser, verifyEditProfileOtp);


// ======================================================
// SHIPPING ADDRESS APIs
// ======================================================

router.post('/addShippingAddress', isUser, addShippingAddress);
router.put('/editShippingAddress', isUser, editShippingAddress);
router.delete('/deleteShippingAddress/:id', isUser, deleteShippingAddress);
router.get('/getShippingAddresses', isUser, getShippingAddresses);


// ======================================================
// BILLING ADDRESS APIs
// ======================================================

router.post('/addBillingAddress', isUser, addBillingAddress);
router.put('/editBillingAddress', isUser, editBillingAddress);
router.delete('/deleteBillingAddress/:id', isUser, deleteBillingAddress);
router.get('/getBillingAddresses', isUser, getBillingAddresses);


// ======================================================
// ORDERS AND REVIEWS
// ======================================================

router.get('/getAllorder', isUser, getAllorder);
router.get('/orderDetails/:id', isUser, getorderDetails);
router.post('/reviews', isUser, writeReviews);


// ======================================================
// GOLD RATE
// ======================================================

router.get('/goldrate', getGoldRate);


// ======================================================
// CONTACT US
// ======================================================

router.post('/contactUs', contactUs);
router.get('/getCategoryNames', fetchCategoryNames);
router.get('/getTermsAndCondition', getTermsAndCondition);


// ======================================================
// PINCODE VALIDATION
// ======================================================

router.post("/create-pincode-validation", getPincodeValidation);


// ======================================================
// USER NOTIFICATIONS
// ======================================================

router.get('/notifications', isUser, getMyNotifications);
router.patch('/notifications/read-all', isUser, markAllNotificationsRead);
router.patch('/notifications/:id/read', isUser, markNotificationRead);
router.post('/register-fcm-token', isUser, registerFcmToken);
router.delete('/register-fcm-token', isUser, removeFcmToken);


export default router;
