#!/bin/bash

# Exit on error
set -e

# Enable debug if needed
# set -x

echo "Building and verifying all packages..."
bun run build

echo "Publishing all packages in dependency order..."

# Publish core first, then Vue before Nuxt, then remaining bindings.
ORDERED_PACKAGES=(ts-maps vue react react-native svelte solid stx nuxt)
for package_name in "${ORDERED_PACKAGES[@]}" ; do
  dir="packages/$package_name"
  if [[ -d "$dir" ]]; then
    package_json="$dir/package.json"

    echo "----------------------------------------"
    echo "Processing $package_name..."

    # Check if package is private using Bun
    if command -v bun >/dev/null 2>&1; then
      is_private=$(bun --eval "try { const pkg = JSON.parse(require('fs').readFileSync('$package_json', 'utf8')); console.log(pkg.private === true ? 'true' : 'false'); } catch(e) { console.log('false'); }")
      # Then try jq as a fallback
    elif command -v jq >/dev/null 2>&1; then
      is_private=$(jq -r '.private // false' "$package_json")
      # Finally fall back to grep
    else
      private_check=$(grep -E '"private":\s*true' "$package_json" || echo "")
      if [[ -n "$private_check" ]]; then
        is_private="true"
      else
        is_private="false"
      fi
    fi

    echo "Package $package_name private status: $is_private"

    if [[ "$is_private" = "true" ]]; then
      echo "Skipping $package_name (private package)"
    else
      echo "Publishing $package_name..."
      cd "$dir" || { echo "Could not cd into $dir"; exit 1; }
      bun publish --access public
      cd - > /dev/null || exit 1  # Suppress the directory change message
    fi

    echo "----------------------------------------"
  fi
done

echo "All packages published successfully!"
