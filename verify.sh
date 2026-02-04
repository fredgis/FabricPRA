#!/bin/bash
# PRA Zone Manager - Verification Script
# This script verifies that the workload is correctly set up and ready to run

set -e

echo "🔍 PRA Zone Manager - Installation Verification"
echo "================================================"
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check Node.js
echo -n "Checking Node.js version... "
if command -v node &> /dev/null; then
    NODE_VERSION=$(node --version)
    echo -e "${GREEN}✓${NC} $NODE_VERSION"
else
    echo -e "${RED}✗ Node.js not found${NC}"
    exit 1
fi

# Check npm
echo -n "Checking npm version... "
if command -v npm &> /dev/null; then
    NPM_VERSION=$(npm --version)
    echo -e "${GREEN}✓${NC} $NPM_VERSION"
else
    echo -e "${RED}✗ npm not found${NC}"
    exit 1
fi

# Check project structure
echo -n "Checking project structure... "
if [ -d "Workload/Frontend" ] && [ -d "Workload/Backend" ] && [ -d "Workload/Manifest" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗ Project structure incomplete${NC}"
    exit 1
fi

# Check Frontend
echo ""
echo "Frontend Checks:"
echo "----------------"

echo -n "  package.json exists... "
if [ -f "Workload/Frontend/package.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

echo -n "  Dependencies installed... "
if [ -d "Workload/Frontend/node_modules" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Not installed${NC} (run: cd Workload/Frontend && npm install)"
fi

echo -n "  TypeScript configured... "
if [ -f "Workload/Frontend/tsconfig.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

# Check Backend
echo ""
echo "Backend Checks:"
echo "---------------"

echo -n "  package.json exists... "
if [ -f "Workload/Backend/package.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

echo -n "  Dependencies installed... "
if [ -d "Workload/Backend/node_modules" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Not installed${NC} (run: cd Workload/Backend && npm install)"
fi

echo -n "  TypeScript configured... "
if [ -f "Workload/Backend/tsconfig.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

# Check Manifest
echo ""
echo "Manifest Checks:"
echo "----------------"

echo -n "  WorkloadManifest.xml... "
if [ -f "Workload/Manifest/WorkloadManifest.xml" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

echo -n "  Product.json... "
if [ -f "Workload/Manifest/Product.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

echo -n "  PRAZoneConfig item... "
if [ -f "Workload/Manifest/items/PRAZoneConfig/PRAZoneConfigItem.json" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
    exit 1
fi

# Check Build Scripts
echo ""
echo "Build Scripts:"
echo "--------------"

echo -n "  build.sh... "
if [ -x "build/scripts/build.sh" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Not executable${NC}"
fi

echo -n "  package.sh... "
if [ -x "build/scripts/package.sh" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Not executable${NC}"
fi

# Check Documentation
echo ""
echo "Documentation:"
echo "--------------"

echo -n "  README.md... "
if [ -f "README.md" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${RED}✗${NC}"
fi

echo -n "  QUICKSTART.md... "
if [ -f "docs/QUICKSTART.md" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Missing${NC}"
fi

echo -n "  DEPLOYMENT.md... "
if [ -f "docs/DEPLOYMENT.md" ]; then
    echo -e "${GREEN}✓${NC}"
else
    echo -e "${YELLOW}! Missing${NC}"
fi

# Summary
echo ""
echo "================================================"
echo -e "${GREEN}✓ Verification Complete!${NC}"
echo ""
echo "Next Steps:"
echo "1. Install dependencies if not already done:"
echo "   cd Workload/Frontend && npm install"
echo "   cd ../Backend && npm install"
echo ""
echo "2. Build the project:"
echo "   ./build/scripts/build.sh"
echo ""
echo "3. Run locally (see docs/QUICKSTART.md):"
echo "   Terminal 1: cd Workload/Backend && npm run dev"
echo "   Terminal 2: cd Workload/Frontend && npm run dev"
echo ""
echo "4. Open http://localhost:3000 in your browser"
echo ""
echo "For more information, see README.md"
