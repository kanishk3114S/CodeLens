import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    // Embedded in access tokens; incrementing it invalidates every outstanding access token.
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type UserFields = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserFields>;
export const User = model('User', userSchema, 'users');

/** The only user fields the API ever returns. */
export function publicUser(user: UserDoc) {
  return { id: user.id as string, name: user.name, email: user.email, createdAt: user.createdAt };
}
