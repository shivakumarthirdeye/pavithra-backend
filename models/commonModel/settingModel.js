import mongoose, { Schema } from "mongoose";

const settingSchema = new Schema(
    {
        key: { type: String, unique: true, required: true },
        value: { type: Schema.Types.Mixed },
    },
    { timestamps: true }
);

const Setting = mongoose.models.Setting || mongoose.model("Setting", settingSchema);
export default Setting;