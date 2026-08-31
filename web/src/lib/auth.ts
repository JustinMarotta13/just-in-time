import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import prisma from "@/lib/prisma";

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any, // sometimes NextAuth typings can be strict
  session: {
    strategy: "jwt",
  },
  providers: [
    CredentialsProvider({
      name: 'Password',
      credentials: {
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials, req) {
        if (credentials?.password !== process.env.APP_PASSWORD) {
          return null;
        }

        // Create or get the default user
        let user = await prisma.user.findUnique({
          where: { email: 'admin@local' }
        });

        if (!user) {
          user = await prisma.user.create({
            data: {
              email: 'admin@local',
              name: 'Admin'
            }
          });
        }

        return { id: user.id, email: user.email, name: user.name };
      }
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        // token.sub is the default location NextAuth stores the user ID
        const userId = token.id || token.sub;
        if (userId) {
          session.user.id = userId as string;
        } else {
          // Fallback to fetch from DB if somehow missing in token
          const dbUser = await prisma.user.findUnique({ where: { email: session.user.email! } });
          if (dbUser) {
            session.user.id = dbUser.id;
          }
        }
      }
      return session;
    },
  },
};
