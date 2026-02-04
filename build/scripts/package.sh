#!/bin/bash
set -e

echo "📦 Creating Fabric Workload Package..."

# Ensure build is complete
./build/scripts/build.sh

# Create package directory
PACKAGE_DIR="build/package"
rm -rf $PACKAGE_DIR
mkdir -p $PACKAGE_DIR

# Copy manifest files
echo "📋 Copying manifest files..."
cp -r Workload/Manifest/* $PACKAGE_DIR/

# Copy built frontend
echo "🎨 Copying frontend assets..."
mkdir -p $PACKAGE_DIR/Frontend
cp -r Workload/Frontend/dist/* $PACKAGE_DIR/Frontend/

# Copy built backend
echo "⚙️ Copying backend assets..."
mkdir -p $PACKAGE_DIR/Backend
cp -r Workload/Backend/dist/* $PACKAGE_DIR/Backend/
cp Workload/Backend/package.json $PACKAGE_DIR/Backend/

# Create NuGet package structure
echo "📦 Creating NuGet package..."
NUGET_DIR="build/nuget"
rm -rf $NUGET_DIR
mkdir -p $NUGET_DIR/content

# Copy everything to NuGet content
cp -r $PACKAGE_DIR/* $NUGET_DIR/content/

# Create nuspec file
cat > $NUGET_DIR/FredGis.PRAZoneManager.nuspec << EOF
<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
  <metadata>
    <id>FredGis.PRAZoneManager</id>
    <version>1.0.0</version>
    <authors>FredGis</authors>
    <description>PRA Zone Manager for Microsoft Fabric - Zone-based disaster recovery for OneLake</description>
    <requireLicenseAcceptance>false</requireLicenseAcceptance>
  </metadata>
</package>
EOF

# Package with NuGet (if available)
if command -v nuget &> /dev/null; then
    cd $NUGET_DIR
    nuget pack FredGis.PRAZoneManager.nuspec
    mv *.nupkg ../
    cd ../..
    echo "✅ NuGet package created: build/FredGis.PRAZoneManager.1.0.0.nupkg"
else
    echo "⚠️ NuGet CLI not found. Manual packaging required."
    echo "📦 Package contents available in: build/package/"
fi

echo "✅ Package creation completed!"
echo "📍 Package location: build/package/"
