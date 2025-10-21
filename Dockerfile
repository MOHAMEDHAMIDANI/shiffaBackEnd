FROM node:24-alpine3.21

WORKDIR /app

# Copy package files first (better caching)
COPY package*.json ./
COPY tsconfig*.json ./

# Install dependencies
RUN npm install

# Install Nest CLI globally for better watch mode
RUN npm install -g @nestjs/cli

# Copy source code
COPY . .

# Expose port
EXPOSE 3000

# Use Nest CLI directly for better hot reload
CMD ["nest", "start", "--watch", "--preserveWatchOutput"]