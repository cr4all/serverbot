import mongoose from 'mongoose';
import './Bot';
import './User';
const BotInstanceSchema = new mongoose.Schema(
    {
        botId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Bot',
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        name: {
            type: String, // User defined name for the instance
            required: true,
        },
        lastBalance: {
            type: Number,
            default: 0,
        },
        config: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
            validate: {
                validator: function (v: any) {
                    if (!v) return true; // nothing to validate
                    const allowed = ['COMMON', 'UNITED_KINGDOM', 'SPAIN', 'ITALY', 'GREECE', 'AUSTRALIA', 'FINLAND', 'BRAZIL', 'NETHERLANDS', 'CANADA'];
                    if (v.locale === undefined || v.locale === null) return true; // optional
                    return allowed.includes(v.locale);
                },
                message: (props: any) => `Invalid locale '${props.value?.locale}'`,
            },
        },
        status: {
            type: String,
            enum: ['STOPPED', 'STARTING', 'RUNNING', 'ERROR', 'STOPPING'],
            default: 'STOPPED',
        },
        lastHeartbeat: {
            type: Date,
        },
        shareTokenHash: {
            type: String,
            select: false,
            index: true,
            sparse: true,
        },
        shareEnabled: {
            type: Boolean,
            default: false,
        },
        shareCreatedAt: {
            type: Date,
        },
        shareCreatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        shareExpiresAt: {
            type: Date,
        },
        /** When true, anyone holding the share link may edit config and start/stop. */
        shareCanControl: {
            type: Boolean,
            default: false,
        },
    },
    { timestamps: true }
);

const ExistingBotInstanceModel = mongoose.models.BotInstance;
if (ExistingBotInstanceModel) {
    const schema = (ExistingBotInstanceModel as { schema?: mongoose.Schema }).schema;
    if (schema && !schema.path('shareCanControl')) {
        schema.add({
            shareCanControl: { type: Boolean, default: false },
        });
    }
}

export default ExistingBotInstanceModel || mongoose.model('BotInstance', BotInstanceSchema);
