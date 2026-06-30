import CustomError from "../utils/customError.js";
import JwtService from "../utils/jwtService.js";

export const isAdmin = async (req, res, next) => {
    try {
        // get header
        const authHeader = req.headers.authorization;

        if (!authHeader) {
            return next(new CustomError("unAuthorized", 401))
        }

        // get token
        const token = authHeader.split(' ')[1]

        const { _id, email, isAdmin } = await JwtService.verify(token)

        if (!isAdmin) {
            return next(new CustomError("unAuthorized", 401))
        }

        // set id & email
        req.user = {
            _id,
            email,
            isAdmin
        }

        next();
    } catch (err) {
        return next(new CustomError("unAuthorized", 401))
    }
}

export const isUser = async (req, res, next) => {
    try {
        // get header
        const authHeader = req.headers.authorization;

        if (!authHeader) {
            return next(new CustomError("unAuthorized", 401))
        }

        // get token
        const token = authHeader.split(' ')[1]

        const { _id, userType, email } = await JwtService.verify(token)

        

        if (!_id) {
            return next(new CustomError("unAuthorized", 401))
        }

        // set id & email
        req.user = {
            _id,
            email,
            userType
        }

        next();
    } catch (err) {
        return next(new CustomError("unAuthorized", 401))
    }
}