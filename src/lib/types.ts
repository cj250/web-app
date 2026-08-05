export type UserRole = "ADMIN" | "EDITOR" | "USER";

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
};

export type StoredUser = PublicUser & {
  passwordHash: string;
};
