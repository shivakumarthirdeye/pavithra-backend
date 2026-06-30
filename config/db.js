import mongoose from "mongoose";
import dotenv from 'dotenv';

dotenv.config();

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.DB_URL)
        console.log("database connected successfully!")
    } catch (err) {
        console.log(err);
        console.log("failed to connect due to server error!")
    }
}

export default connectDB;