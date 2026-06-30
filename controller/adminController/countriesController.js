

import Countries from "../../models/adminModels/countryModel.js";
import CustomError from "../../utils/customError.js"
import sendResponse from "../../utils/sendResponse.js";



export const addCountry = async (req, res, next) => {
    const { name } = req.body;

    if (!name) {
        return next(new CustomError("All fields are required", 400));
    }
    try {
        const isExit = await Countries.findOne({ name });


        if (isExit) {
            return next(new CustomError("country already exist", 400));
        }

        const data = await Countries.create({
            ...req.body,
        });

        return sendResponse(res, 200, {
            message: "country added successfully",
            data,
        });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};


export const editCountry = async (req, res, next) => {
    try {
        const id = req.params.id;
        const { name } = req.body;

        if(!name){
            return next(new CustomError('all field required',400))
        }

        const isExistCountry = await Countries.findById(id);


        if (!isExistCountry) {
            return next(new CustomError("country does not exist", 400));
        }

        const isExist = await Countries.findOne({
            name,
            $nor: [
                {
                    _id: id,
                },
            ],
        });

        if (isExist) {
            return next(new CustomError("country already exist", 400));
        }

        const data = await Countries.findByIdAndUpdate(
            id,
            {
                $set: {
                    ...req.body,
                },
            },
            { new: true, returnDocument: true }
        );

        return sendResponse(res, 200, { message: 'country edited successfully', data });

    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};

export const getSingleCountry = async (req, res, next) => {
    try {
        const id = req.params.id;
        const data = await Countries.findOne({
            _id: id,
        });

        if (!data) {
            return next(new CustomError('user not found', 404));
        }
        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};


export const getAllCountries = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const search = req.query.search || "";
        const sortBy = req.query.sortBy || "createdAt"; // Default sorting field
        const order = req.query.order ? (req.query.order === "asc" ? 1 : -1) : -1; // Default to newest first

        const matchConditions = {};

        if (search) {
            matchConditions.name = { $regex: new RegExp(`^${search}`, "i") };
        }

        const data = await Countries.aggregate([
            { $match: matchConditions },
            { $sort: { [sortBy]: order } }, // Sorting applied before pagination
            { $skip: (page - 1) * limit },
            { $limit: limit }
        ]);

        const totalItems = await Countries.countDocuments(matchConditions);
        const totalPages = Math.ceil(totalItems / limit);

        return sendResponse(res, 200, data, {
            totalPages,
            currentPage: page,
            limit,
            totalItems,
        });
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};


export const exportCountries = async (req, res, next) => {
    try {
        const data = await Countries.find().sort({ createdAt: -1 });
        return sendResponse(res, 200, data);
    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}


export const deleteCountry = async (req, res, next) => {
    try {
        const id = req.params.id;
        const data = await Countries.findByIdAndDelete(id);

        if (!data) {
            return next(new CustomError("country not found", 404));
        }
        return sendResponse(res, 200, { message: 'country Deleted successfully', data });
        
    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};