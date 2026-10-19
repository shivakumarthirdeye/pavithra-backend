import { Router } from "express";
import { loginWithPhone, register, resendOtpForLogin, resendOtpForLoginWithEmail, resendOtpForRegistration, userLogin, verifyLoginWithPhone, verifyOtpController, verifyPhoneOtpController, verifyuserLogin } from "../controller/userController/auth.js";
import { validateUser } from "../middleware/validation/validateuser.js";
import { getAllappearances } from "../controller/commonController/getAllApearences.js";
import { fetchCategoryNames, getMaximumAmountOfProduct, getPopularProducts, getProductByCategory, getProductdetails, getProducts, incProductCount } from "../controller/userController/products.js";
import { addToWishList, deleteCartItem, deleteProductFromwishlist, getAllCartList, getAllwishList, moveToCart, resetUnreadCounts, updateCartQuantity, updateWishList } from "../controller/userController/wishlistController.js";
import { isUser } from "../middleware/auth.js";
import { addShippingAddress, contactUs, deleteBillingAddress, deleteShippingAddress, editShippingAddress, getShippingAddresses, getUserProfile, updateUserProfile, verifyEditProfileOtp } from "../controller/userController/settings.js";
import { searchProducts } from "../controller/userController/searchProductController.js";
import { applyCoupon, getValidCoupons } from "../controller/userController/coupons.js";
import { getAllorder, getPincodeValidation, handlePaymentResponse, handlePaymentResponseForPendingAmount, paymentStepOne, paymentStepOneHdfc, payPendingAmountHdfc, payRemainingprice, payRemainingpriceForMultiplleProduct, placeOrder, saveOrderDraft } from "../controller/userController/order.js";
import { writeReviews } from "../controller/userController/reviews.js";
import { getorderDetails } from "../controller/adminController/orderController.js";
import { getGoldRate } from "../controller/userController/goldRateController.js";
import { putPreSignedUrl, deleteProfileImage } from "../config/s3.js";
import { upload } from "../controller/commonController/uploadFile.js";
import { getTermsAndCondition } from "../controller/adminController/termsAndConditionController.js";
import { getMyNotifications, markNotificationRead, markAllNotificationsRead } from "../controller/userController/userNotificationController.js";

const router = Router();

//onboarding
router.post('/register',validateUser,register)
router.post('/verify-otp',verifyOtpController)
router.post('/verify-phone-otp',verifyPhoneOtpController)
router.post('/resendOtpForRegistration',resendOtpForRegistration)

//search
router.get('/searchproduct',searchProducts)


// utils
router.post("/uploadFile", isUser, upload)
router.post("/get-put-url", isUser, putPreSignedUrl)
router.delete("/delete-profile-image", isUser, deleteProfileImage)

//login
router.post('/login',userLogin)
router.post('/verifyLogin',verifyuserLogin)
router.post('/resendOtpForLoginWithEmail',resendOtpForLoginWithEmail)

//loginWithPhone
router.post('/loginWithPhone',loginWithPhone)
router.post('/verifyLoginWithPhone',verifyLoginWithPhone)
router.post('/resendOtpForLogin',resendOtpForLogin)

//appearances ------------------------------------------------------------------------------------------------------
router.get('/appearances/getAllAppearances',getAllappearances)


//products----------------------------------------------------------------------------------------------

router.get('/product/getproductbycategory/:id',getProductByCategory)
router.get('/product/getproductbyid/:id',getProductdetails)
router.get('/products',getProducts)
router.post("/product/inc-count/:id",incProductCount)
router.get("/product/get-popular-products",getPopularProducts)
router.get('/get-max-product-price',getMaximumAmountOfProduct)
// router.put('/migrate', migrateS3Urls)

//wishlist---------------------------------------------------------------------------------------------------
router.post('/wishlist',isUser,addToWishList)
router.get('/wishlist',isUser,getAllwishList)
router.put('/wishlist',isUser,updateWishList)
router.delete('/wishlist/:id',isUser,deleteProductFromwishlist)
router.put('/resetUnreadCounts',isUser,resetUnreadCounts)

//cart------------------------------------------------------------------------------------------------------
router.post('/cart',isUser,moveToCart)
router.get('/cart',isUser,getAllCartList)
router.put('/cart',isUser,updateCartQuantity)
router.delete('/cart/:id',isUser,deleteCartItem)


//coupons--------------------------------------------------------------------------------------------------
router.get('/getallcoupons',isUser,getValidCoupons)
router.post('/applycoupons',isUser,applyCoupon)


//placeOrder-------------------------------------------------------------------------------------------------
router.post('/paymentStepOne',isUser,paymentStepOne)
router.post('/paymentStepOneHdfc',isUser,paymentStepOneHdfc)
router.post("/handlePaymentResponse", handlePaymentResponse)

router.post("/saveOrderDraft",isUser,saveOrderDraft)
router.post('/placeOrder',isUser,placeOrder)
router.post('/payRemainingprice',isUser,payRemainingprice)
router.post('/payPendingAmountHdfc',isUser,payPendingAmountHdfc)
router.post("/handlePaymentResponseForPendingAmount", handlePaymentResponseForPendingAmount)
router.post('/payRemainingpriceForMultiplleProduct',isUser,payRemainingpriceForMultiplleProduct)

//settings
router.get('/userprofile',isUser,getUserProfile)
router.put('/updateProfile',isUser,updateUserProfile)
router.post('/verifyEditProfileOtp',isUser,verifyEditProfileOtp)
router.post('/addShippingAddress',isUser,addShippingAddress)
router.put('/editShippingAddress',isUser,editShippingAddress)
router.delete('/deleteShippingAddress/:id',isUser,deleteShippingAddress)
router.delete('/deleteBillingAddress/:id',isUser,deleteBillingAddress)
router.get('/getShippingAddresses',isUser,getShippingAddresses)
router.get('/getAllorder',isUser,getAllorder)
router.get('/orderDetails/:id',isUser,getorderDetails)
router.post('/reviews',isUser,writeReviews)

//Goldrate
router.get('/goldrate',getGoldRate)

//Contact us
router.post('/contactUs',contactUs)
router.get('/getCategoryNames',fetchCategoryNames)
router.get('/getTermsAndCondition', getTermsAndCondition)

//Pincode validation sequel api
router.post("/create-pincode-validation",getPincodeValidation)

//User notifications (customer app)
router.get('/notifications',isUser,getMyNotifications)
router.patch('/notifications/read-all',isUser,markAllNotificationsRead)
router.patch('/notifications/:id/read',isUser,markNotificationRead)

export default router