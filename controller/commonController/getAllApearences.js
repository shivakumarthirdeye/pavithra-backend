import Aboutus from "../../models/adminModels/aboutusModel.js";
import Brandslider from "../../models/adminModels/brandsliderModel.js";
import Category from "../../models/adminModels/categoryModel.js";
import Counters from "../../models/adminModels/countersModel.js";
import FeaturedProduct from "../../models/adminModels/featuredProductsModel.js";
import GoldRate from "../../models/adminModels/goldRateModel.js";
import HeroBanner from "../../models/adminModels/herobannerModel.js";
import Instagram from "../../models/adminModels/instagramModel.js";
import OfferBanner from "../../models/adminModels/offersBanner.js";
import Sliders from "../../models/adminModels/sliderModel.js";
import Testimonials from "../../models/adminModels/testimonialsModel.js";
import TopCategory from "../../models/adminModels/topcategories.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";
import { calculatePrice } from "../userController/products.js";

export const getAllappearances = async (req, res, next) => {
    try {

        const herobanner = await HeroBanner.find();
        // const categoriesData = await TopCategory.find().populate('categories', '_id name description thumbnailPhoto parentId');
        const aboutus = await Aboutus.find()
        const sliders = await Sliders.find();
        const brandSliders = await Brandslider.find()
        const featurerdproducts = await FeaturedProduct.find().populate('products');
        const offerbanner = await OfferBanner.find();
        const testimonials = await Testimonials.find()
        const counters = await Counters.find()
        const instagram = await Instagram.find()
        // const categories = await TopCategory.find().populate('categories');

        const goldRateData = await GoldRate.find();
        const goldRate = goldRateData[0];

        // Add sellingPrice and totalPrice to each product
        const featured = featurerdproducts[0];
        const featuredProduct = featured?.products?.map((product) => {
            const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate?.k22 : goldRate?.k18;
            const { totalPrice, sellingPrice } = calculatePrice(product.pricing, product.discount, goldrate);
            return {
              ...product._doc,
              totalPrice,
              sellingPrice
            };
          });
          
          const topCategoryData = await TopCategory.findOne()
          .populate({
            path: 'categories',
            select: '_id name description thumbnailPhoto parentId',
          })
          .lean();
    
        const allCategories = topCategoryData?.categories || [];
    
        // Get all subcategories whose parentId is in the list of category IDs
        const categoryIds = allCategories.map(cat => cat._id);
        const subcategories = await Category.find({
          parentId: { $in: categoryIds }
        }).select('_id name description thumbnailPhoto parentId').lean();
    
        // Group subcategories under their parent
        const subcategoryMap = {};
        subcategories.forEach(sub => {
          const parentId = sub.parentId.toString();
          if (!subcategoryMap[parentId]) subcategoryMap[parentId] = [];
          subcategoryMap[parentId].push(sub);
        });
    
        // Attach subcategories to main categories
        const categoriesWithSub = allCategories.map(cat => ({
          ...cat,
          subcategories: subcategoryMap[cat._id.toString()] || []
        }));
    
          
        return sendResponse(res, 200, {
            herobanner: herobanner[0],
            aboutus : aboutus[0], 
            sliders: sliders[0],
            brandSliders: brandSliders[0],
            categories: categoriesWithSub,
            featurerdproducts:featuredProduct,
            offerbanner:offerbanner[0],
            testimonials:testimonials[0],
            counters:counters[0],
            instagram:instagram[0]
        })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

export const getOfferBanner = async (req, res, next) => {
  try {
    const banner = await OfferBanner.findOne();
    if (!banner) return res.status(404).json({ success: false, message: 'Offer banner not found' });
    res.json({ success: true, data: banner });
  } catch (err) {
    next(err); 
  }
};

export const updateOfferBannerField = async (req, res, next) => {
  try {
    const { field, value } = req.body;
    if (!field) return res.status(400).json({ success: false, message: 'Field name is required' });

    const banner = await OfferBanner.findOne();
    if (!banner) return res.status(404).json({ success: false, message: 'Offer banner not found' });

    banner[field] = value;
    await banner.save();

    res.json({ success: true, message: `${field} updated successfully`, data: banner });
  } catch (err) {
    next(err);
  }
};