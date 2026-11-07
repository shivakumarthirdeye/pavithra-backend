import { Router } from "express";
import { adminForgotPass, adminLogin, changeAdminPassword, createAdmin, editAccount, getAdminprofile, resetAdminPassword } from "../controller/adminController/adminAuth.js";
import { validateResetPassword } from "../middleware/validation/validateresetpassword.js";
import { addCategory, deleteCategory, editCategory, ExportCategory, getAllCategory, getSingleCategory } from "../controller/adminController/categoryController.js";
import { isAdmin } from "../middleware/auth.js";
import { addSubCategory, deleteSubCategory, editSubCategory, ExportSubcategories, getAllSubCategory, getSingleSubCategory } from "../controller/adminController/subcategoryController.js";
import { deleteCustomer, exportCustomer, getAllCustomer, getSingleCustomer, trashCustomerOrder, deleteCustomerById } from "../controller/adminController/customersControllers.js";
import { addCountry, deleteCountry, editCountry, exportCountries, getAllCountries, getSingleCountry } from "../controller/adminController/countriesController.js";
import { authenticateToken } from "../middleware/jwtDecode.js";
import { createSlider, getSliders } from "../controller/adminController/sliderController.js";
import { createHeroBanner, getHeroBanner } from "../controller/adminController/herobanner.js";
import { createCategories, getCategories } from "../controller/adminController/categoriesAppearances.js";
import { createAboutus, getAboutus } from "../controller/adminController/aboutuscontroller.js";
import { createBrandSlider, getBrandSlider } from "../controller/adminController/brandSliderController.js";
import { createofferbanner, getofferbanner } from "../controller/adminController/offerBannerController.js";
import { createCounters, getCounters } from "../controller/adminController/countersController.js";
import { createtestimonials, getTestimonials } from "../controller/adminController/testimonialsController.js";
import { addProduct, deleteProdcut, editProduct, exportproduct, getAllProduct, getProductdetails, truncateProductPrices } from "../controller/adminController/productController.js";
import { createFeaturerProducts, getAllfeaturerproducts } from "../controller/adminController/featurerProductController.js";
import { createInstagram, getInstagram } from "../controller/adminController/instagramController.js";
import { getGoldRate, updateGoldRate } from "../controller/adminController/goldRateController.js";
import { putPreSignedUrl, deleteS3Object } from "../config/s3.js";
import { upload } from "../controller/commonController/uploadFile.js";
import { addCoupon, deleteCoupon, exportCoupons, getCouponById, getCoupons, updateCoupon } from "../controller/adminController/couponController.js";
import { editReview, getAllOrder, getAllOrderExport, getAllOrderWithMultipleProducts, getAllTrashedOrder, getorderDetails, getOrderStatistics, getreview, rejectorapprove, revertDeletedOrder, trashOrder, updateOrderStatus, updatePendingPrice, updatePendingPriceMultiProducts } from "../controller/adminController/orderController.js";
import { getAllNotifications, ReadedNotifications, markAllNotificationsAsRead, deleteAllReadNotifications } from "../controller/adminController/notificationController.js";
import {dashboardStatistics} from "../controller/adminController/dashboardStatistics.js"
import { createTermsAndCondition, getTermsAndCondition } from "../controller/adminController/termsAndConditionController.js";
import { reviewRemainingPayment } from "../controller/commonController/remainingPayment.js";
import notifyOnStatusChange from "../middleware/notifyOrderStatusChange.js";



const router = Router();

//dashboard statistics
router.get("/dashboard/get-statistics",dashboardStatistics);
//auth-----------------------------------------------------------------------------------------------------
router.post('/adminRegister',createAdmin);
router.post('/login',adminLogin)
router.post('/forgetPassword',adminForgotPass)
router.put('/resetPassword',resetAdminPassword)


// utils
router.post("/uploadFile", isAdmin, upload)
router.post("/get-put-url", isAdmin, putPreSignedUrl)
router.delete('/delete-image', isAdmin, deleteS3Object)

//goldrate---------------------------------------------------------------------------------------------------
router.post('/goldrate',isAdmin,updateGoldRate)
router.get('/goldrate',isAdmin,getGoldRate)

//categories--------------------------------------------------------------------------------------------------
router.post('/category',isAdmin,addCategory)
router.put('/category/:id',isAdmin,editCategory)
router.get('/category/:id',isAdmin,getSingleCategory)
router.get('/category',isAdmin,getAllCategory)
router.delete('/category/:id',isAdmin,deleteCategory)
router.get('/allcategories',isAdmin,ExportCategory)

//subcategories-----------------------------------------------------------------------------------------------

router.post('/subcategory',isAdmin,addSubCategory)
router.put('/subcategory/:id',isAdmin,editSubCategory)
router.get('/subcategory/:id',isAdmin,getSingleSubCategory)
router.get('/subcategory',isAdmin,getAllSubCategory)
router.delete('/subcategory/:id',isAdmin,deleteSubCategory)
router.get('/allsubcategories',isAdmin,ExportSubcategories)

//products---------------------------------------------------------------------------------------------------------

// TEMPORARY, intentionally unauthenticated: Remove after the price cleanup is complete.
router.post('/products/truncate-prices',truncateProductPrices)

router.post('/product',isAdmin,addProduct)
router.get('/product',isAdmin,getAllProduct)
router.get('/exportproduct',isAdmin,exportproduct)
router.put('/product/:id',isAdmin,editProduct)
router.get('/product/:id',isAdmin,getProductdetails)
router.delete('/product/:id',isAdmin,deleteProdcut)

//orders---------------------------------------------------------------------------------------------------
router.get('/getOrderStatistics',isAdmin,getOrderStatistics)
router.get('/orders',isAdmin,getAllOrder)
router.get('/getAllOrderWithMultipleProducts',isAdmin,getAllOrderWithMultipleProducts)
router.get('/orders/:id',isAdmin,getorderDetails)
router.put('/trashorder/:id',isAdmin,trashOrder)
router.get('/trashorder',isAdmin,getAllTrashedOrder)
router.put('/updatePendingOrder/:id',isAdmin,updatePendingPrice)
router.put('/updateOrderStatus/:id',isAdmin,updateOrderStatus)
router.get('/reviews/:id',isAdmin,getreview)
router.put('/rejectorapprove/:id',isAdmin,rejectorapprove)
router.put('/reviews/:id',isAdmin,editReview)
router.put("/revert-deleted-order/:orderId",isAdmin,revertDeletedOrder)
router.get("/getAllOrderExport",isAdmin,getAllOrderExport)
router.put("/order/update-multi-product/:orderId/:productId",isAdmin,updatePendingPriceMultiProducts)
// Approve / reject a remaining-amount receipt (bank transfer / international wire) on an existing order
router.patch('/orders/:id/remaining-payments/:paymentId',isAdmin,reviewRemainingPayment)
// router.delete("/delete-all-orders", hardDeleteAllOrders)

//customers-------------------------------------------------------------------------------------------------
router.get('/customer',isAdmin,getAllCustomer)
router.get('/customer/:id',isAdmin,getSingleCustomer)
router.delete('/customer/:id',isAdmin,deleteCustomer)
router.get('/exportCustomer',isAdmin,exportCustomer)
router.put('/trashCustomerOrder/:id',isAdmin,trashCustomerOrder)
router.delete("/delete-customer/:id", deleteCustomerById);


//coupons   
router.post('/coupons',isAdmin,addCoupon)
router.put('/coupons/:id',isAdmin,updateCoupon)
router.delete('/coupons/:id',isAdmin,deleteCoupon)
router.get('/coupons/:id',isAdmin,getCouponById)
router.get('/coupons',isAdmin,getCoupons)
router.get('/exportCoupons',isAdmin,exportCoupons)


//countries-------------------------------------------------------------------------------------------------
router.post('/country',isAdmin,addCountry)
router.put('/country/:id',isAdmin,editCountry)
router.get('/country',isAdmin,getAllCountries)
router.get('/country/:id',isAdmin,getSingleCountry)
router.delete('/country/:id',isAdmin,deleteCountry)
router.get('/exportCountries',isAdmin,exportCountries)

//appearances---------------------------------------------------------------------------------------------
router.post('/appearance/slider', isAdmin, createSlider)
router.get('/appearance/slider', isAdmin, getSliders)

router.post('/appearance/herobanner', isAdmin, createHeroBanner)
router.get('/appearance/herobanner', isAdmin, getHeroBanner)

router.post('/appearance/category', isAdmin, createCategories)
router.get('/appearance/category', isAdmin, getCategories)

router.post('/appearance/aboutus', isAdmin, createAboutus)
router.get('/appearance/aboutus', isAdmin, getAboutus)

router.post('/appearance/brandslider', isAdmin, createBrandSlider)
router.get('/appearance/brandslider', isAdmin, getBrandSlider)

router.post('/appearance/offerbanner', isAdmin, createofferbanner)
router.get('/appearance/offerbanner', isAdmin, getofferbanner)

router.post('/appearance/counters', isAdmin, createCounters)
router.get('/appearance/counters', isAdmin, getCounters)

router.post('/appearance/testimonials', isAdmin, createtestimonials)
router.get('/appearance/testimonials', isAdmin, getTestimonials)

router.post('/appearance/featurerdProducts', isAdmin, createFeaturerProducts)
router.get('/appearance/featurerdProducts', isAdmin, getAllfeaturerproducts)

router.post('/appearance/instagram', isAdmin, createInstagram)
router.get('/appearance/instagram', isAdmin, getInstagram)

//settings-----------------------------------------------------------------------------------------------

router.get('/getadminprofile',authenticateToken, getAdminprofile)
router.put('/updateAdminProfile',authenticateToken, editAccount)
router.put('/changePassword', validateResetPassword,authenticateToken,changeAdminPassword)
router.put("/updateOrderstatus/:id", isAdmin, notifyOnStatusChange, updateOrderStatus);
//Notification

router.get('/getAllNotifications',authenticateToken, getAllNotifications)
router.put('/readedNotification/:id',authenticateToken, ReadedNotifications)
router.put('/mark-all-read', authenticateToken, markAllNotificationsAsRead)
router.delete('/delete-all-read-notifications', authenticateToken, deleteAllReadNotifications)

//Terms and conditions
router.post('/addTermsAndCondition',isAdmin,createTermsAndCondition)
router.get('/getTermsAndCondition', getTermsAndCondition)


export default router
