FROM node:20-alpine

WORKDIR /app

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

# Copy package files and install dependencies
COPY package*.json ./
RUN npm install

# Copy Prisma schema and generate client
COPY prisma ./prisma/
RUN npx prisma generate

# Copy the rest of the application code
COPY . .

# Expose port 3000
EXPOSE 3000

# Run Prisma db push to initialize the database schema, then start the development server
# -H 0.0.0.0: required so the host can reach the dev server through Docker port mapping
CMD ["sh", "-c", "npx prisma db push && npm run dev -- -H 0.0.0.0"]
