import Testimonials from "../../models/adminModels/testimonialsModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


// export const createtestimonials = async (req, res, next) => {
//   try {

//     console.log("req.bpody",req.body)

//     const {image} = req.body;

//     const imageArray = image.split(',')
    
//     const isExist = await Testimonials.find();

//     if (isExist.length > 0) {
//       const data = await Testimonials.findByIdAndUpdate(isExist[0]._id, req.body, { new: true })
//       return sendResponse(res, 200, data)
//     }
//     const data = await Testimonials.create(req.body);
//     return sendResponse(res, 200, data);
//   } catch (error) {
//     console.log(error);
    
//     return next(new CustomError("Error creating Testimonials", 400));
//   }
// };

export const createtestimonials = async (req, res, next) => {
  try {
    console.log("req.body", req.body);

    let { customerName, image } = req.body;

    // If image is an array with one comma-separated string, split it
    if (Array.isArray(image) && image.length === 1 && typeof image[0] === 'string') {
      image = image[0].split(',').map((img) => img.trim());
    }

    const payload = {
      customerName,
      image,
    };

    const isExist = await Testimonials.find();

    if (isExist.length > 0) {
      const data = await Testimonials.findByIdAndUpdate(isExist[0]._id, payload, { new: true });
      return sendResponse(res, 200, data);
    }

    const data = await Testimonials.create(payload);
    return sendResponse(res, 200, data);
  } catch (error) {
    console.error(error);
    return next(new CustomError("Error creating Testimonials", 400));
  }
};



export const getTestimonials = async (req, res, next) => {
  try {
    const data = await Testimonials.find();
    return sendResponse(res, 200, data[0]);
  } catch (error) {
    return next(new CustomError("Error fetching Testimonials", 500));
  }
};
