#!/bin/bash
set -e

echo "🔨 Building PRA Zone Manager Workload..."

# Build Frontend
echo "📦 Building Frontend..."
cd Workload/Frontend
npm install
npm run build
cd ../..

# Build Backend
echo "🔧 Building Backend..."
cd Workload/Backend
npm install
npm run build
cd ../..

echo "✅ Build completed successfully!"
