import mongoose from "mongoose";
import Wishlist from "../../models/userModels/wishlistModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";
import { calculatePrice, validateDiscount } from "./products.js";
import Cart from "../../models/userModels/cartModel.js";
import GoldRate from "../../models/adminModels/goldRateModel.js";
import User from "../../models/userModels/user_model.js";


// export const addToWishList = async (req, res, next) => {
//     const { _id } = req.user
//     const { productId } = req.body
//     try {

//         const isExist = await Wishlist.findOne({ userId: _id, productId: productId })

//         if (isExist) {
//             const data = await Wishlist.findOneAndDelete({ _id: isExist._id })
//             return sendResponse(res, 200, { message: "product deleted from wishlist", data })
//         }

//         await Cart.deleteOne({ userId: _id, productId });


//         const data = await Wishlist.create({ ...req.body, userId: _id })
//         await User.findByIdAndUpdate(_id, { $inc: { unreadWishlistCount: 1 } });

//         return sendResponse(res, 200, { message: "product added to wishlist", data })

//     } catch (err) {
//         console.log(err);
//         return next(new CustomError())
//     }
// }



export const addToWishList = async (req, res, next) => {
    const { _id } = req.user
    const { productId, quantity } = req.body;

    try {

        await Cart.deleteOne({ userId: _id, productId });

        const existingCartItem = await Wishlist.findOne({ userId: _id, productId });

        if (existingCartItem) {
            existingCartItem.quantity += quantity;
            await existingCartItem.save();
        } else {
            const newCartItem = new Wishlist({
                userId: _id,
                productId,
                quantity,
            });
            await newCartItem.save();
            await User.findByIdAndUpdate(_id, { $inc: { unreadWishlistCount: 1 } });
        }
         
        return res.status(200).json({ message: 'Item added to Wishlist successfully.' });
    } catch (err) {
        console.error('Error moving item to Wishlist:', err);
        return next(new CustomError('Failed to add item to Wishlist.', 500));
    }
};



export const getAllwishList = async (req, res, next) => {
    const { _id } = req.user
    try {

        const wishlistdata = await Wishlist.aggregate([
            {
                $match: { userId: mongoose.Types.ObjectId.createFromHexString(_id) },
            },
            {
                $lookup: {
                    from: 'products',
                    localField: 'productId',
                    foreignField: '_id',
                    as: 'productDetails',
                },
            },
        ]);


        const goldRate = await GoldRate.find();

        const data = wishlistdata?.map((wishlist) => {

            const pro = wishlist?.productDetails?.map((product) => {
                const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

                const { totalPrice, sellingPrice } = calculatePrice(
                    product.pricing,
                    product.discount,
                    goldrate
                );

                return {
                    _id: wishlist._id,
                    productId: product._id,
                    productName: product.productName,
                    price: sellingPrice,
                    quantity: wishlist.quantity,
                    subtotal: sellingPrice * wishlist.quantity,
                    status: product.status,
                    featurerdImage: product.featurerdImage,
                    orderType: product.gold.orderType
                };
            }

            )

            return (pro[0])
        }
        );


        return sendResponse(res, 200, data)

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

export const deleteProductFromwishlist = async (req, res, next) => {
    const { _id } = req.user
    const { id } = req.params
    try {
        const data = await Wishlist.findOneAndDelete({ productId: id, userId: _id });

        if (!data) {
            return next(new CustomError('no product found', 404))
        }

        return sendResponse(res, 200, { message: "product deleted from the wishlist", data })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

export const updateWishList = async (req, res, next) => {
    const { _id } = req.user
    const { productId, quantity } = req.body

    try {

        const wishlistItem = await Wishlist.findOne({ userId: _id, productId });

        if (!wishlistItem) {
            return next(new CustomError('Item not found in wishlist.', 404));
        }

        wishlistItem.quantity = quantity;
        await wishlistItem.save();

        return sendResponse(res, 200, { message: "wishlist item quantitiy updated successfully", wishlistItem })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}


export const moveToCart = async (req, res, next) => {
    const { _id } = req.user
    const { productId, quantity } = req.body;

    try {
        const existingCartItem = await Cart.findOne({ userId: _id, productId });
        if (existingCartItem) {
            return res.status(200).json({ message: 'You already added this product in the cart!' });
        }
        await Wishlist.deleteOne({ userId: _id, productId });

        const newCartItem = new Cart({
            userId: _id,
            productId,
            quantity,
        });
        await newCartItem.save();
        await User.findByIdAndUpdate(_id, { $inc: { unreadCartCount: 1 } });
        
        return res.status(200).json({ message: 'Item added to cart successfully.' });
    } catch (err) {
        console.error('Error moving item to cart:', err);
        return next(new CustomError('Failed to add item to cart.', 500));
    }
};

export const updateCartQuantity = async (req, res, next) => {
    const { _id } = req.user
    const { productId, quantity } = req.body;
    try {
        // Check if the wishlist item exists
        const cartItem = await Cart.findOne({ userId: _id, productId });

        if (!cartItem) {
            return next(new CustomError('Item not found in cart.', 404));
        }

        // Update the quantity
        cartItem.quantity = quantity;
        await cartItem.save();

        return res.status(200).json({ message: 'cart item quantity updated successfully.', cartItem });
    } catch (err) {
        console.error('Error updating cart quantity:', err);
        return next(new CustomError('Failed to update cart quantity.', 500));
    }
};

export const deleteCartItem = async (req, res, next) => {
    const { _id } = req.user
    const { id } = req.params;

    try {
        const cartItem = await Cart.findOneAndDelete({ userId: _id, productId: id });

        if (!cartItem) {
            return next(new CustomError('Item not found in cart.', 404));
        }

        return res.status(200).json({ message: 'cart item removed successfully.' });
    } catch (err) {
        console.error('Error deleting cart item:', err);
        return next(new CustomError('Failed to delete cart item.', 500));
    }
};

export const getAllCartList = async (req, res, next) => {
    const { _id } = req.user
    try {

        const cartData = await Cart.aggregate([
            {
                $match: { userId: mongoose.Types.ObjectId.createFromHexString(_id) },
            },
            {
                $lookup: {
                    from: 'products',
                    localField: 'productId',
                    foreignField: '_id',
                    as: 'productDetails',
                },
            },
        ]);


        const goldRate = await GoldRate.find();

        let overallTotalPrice = 0;
        let overallSellingPrice = 0;

        const data = cartData?.map((cart) => {


            const pro = cart?.productDetails?.map((product) => {
                console.log('product===========',product);
                
                const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

                const { totalPrice, sellingPrice, discountPercentage } = calculatePrice(
                    product.pricing,
                    product.discount,
                    goldrate
                );

                overallTotalPrice += totalPrice * cart.quantity;
                overallSellingPrice += sellingPrice * cart.quantity;


                return {
                    _id: cart._id,
                    productId: product._id,
                    product: product,
                    productName: product.productName,
                    orderType: product?.gold?.orderType,
                    totalPrice,
                    discount: discountPercentage,
                    sellingPrice,
                    quantity: cart.quantity,
                    total: totalPrice * cart.quantity,
                    subtotal: sellingPrice * cart.quantity,
                    status: product.status,
                    featurerdImage: product?.featurerdImage,
                };
            }

            )

            return (pro[0])
        }
        );

        const mrpDiscount = overallTotalPrice - overallSellingPrice

        return sendResponse(res, 200, {
            data,
            totalPrice: overallTotalPrice,
            sellingPrice: overallSellingPrice,
            mrpdiscount: overallTotalPrice - overallSellingPrice,

        })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
};





export const resetUnreadCounts = async (req, res, next) => {
    try {
        const userId = req.user?._id;
        const { type } = req.body; 

        const updateField = type === "cart" ? { unreadCartCount: 0 } : { unreadWishlistCount: 0 };

        await User.findByIdAndUpdate(userId, { $set: updateField });

        return sendResponse(res, 200, { message: `${type} count reset` });
    } catch (error) {
        return next(new CustomError('Failed to reset count', 500));
    }
};
