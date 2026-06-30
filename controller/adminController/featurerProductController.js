import FeaturedProduct from "../../models/adminModels/featuredProductsModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";



export const createFeaturerProducts = async (req, res, next) => {
    try {
        let { products } = req.body;
        if (!Array.isArray(products) || products.length < 8) {
            return next(new CustomError('You must select at least 8 products!', 400));
        }
           products = products.map(id => Number(id));

        let isExist = await FeaturedProduct.findOne();
        if (isExist) {
            isExist.products = products;
            await isExist.save();
            return sendResponse(res, 201, isExist);
        } else {
            const data = await FeaturedProduct.create({ products });
            return sendResponse(res, 201, data);
        }
    } catch (error) {
        return next(new CustomError("Error adding featuredproducts!", 400));
    }
};

export const getAllfeaturerproducts = async (req, res, next) => {
    try {
        const featured = await FeaturedProduct.findOne()
            .populate({
                path: 'products',
                select: 'productName',
            });

        if (!featured) {
            return sendResponse(res, 200, []);
        }

        return sendResponse(res, 200, featured.products);
    } catch (error) {
        console.log(error);
        return next(new CustomError("Error fetching products", 500));
    }
};