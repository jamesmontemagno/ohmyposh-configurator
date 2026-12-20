# Configuration File Migration Guide

## Overview

As of December 30, 2025, the Oh My Posh Configurator has updated its configuration file structure to separate metadata from the actual Oh My Posh configuration. This guide will help you migrate your existing configurations to the new format.

## Review Before Exporting

File, paste, Studio, and theme library imports use the same review rules. The editor keeps the parsed source separate from your edits and preserves unrecognized fields on the theme, blocks, segments, and tooltips. It removes editor IDs, not nested data fields named `id`.

Choose **Review changes** in the export bar to see edits, defaults, and migrations separately. The comparison ignores formatting and object-key order, but keeps array order significant. Unset optional fields do not count as removals. Fields you deliberately delete stay deleted.

The original import stays in this browser with your draft and saved **My Configs** copies. Reopening a saved theme or restoring a draft keeps the comparison, including warnings about converting TOML dates and times or YAML binary data to JSON. Theme exports and **My Configs** backups exclude the original import so they don't include values you deleted. Older saves and imported backups have no original to compare against, but the editor still checks the selected format for data loss.

Legacy segment and tooltip `properties` merge into `options`, including nested settings. If both specify different values for the same key, `options` wins. Review lists the original `properties` path for each value that would be lost.

The configurator parses the proposed JSON, YAML, or TOML output before you copy or download it. Gist and theme submissions always check JSON, regardless of the selected format.

- **Lossy export:** Review lists the affected paths. For example, TOML omits `null` values, so `[1, null, 2]` in `var.items` reports `$.var.items[1]`, not the shifted `2`. Cancel to keep editing or explicitly continue with the reviewed output.
- **Invalid export:** If the configurator cannot generate and read back a valid file, it blocks the export. For example, the TOML writer cannot encode mixed-type arrays such as `[1, "two"]`. Edit the listed arrays or switch to JSON or YAML.

## What Changed?

### Before (Old Format)
Configuration files contained both metadata and the Oh My Posh config wrapped together:

```json
{
  "id": "my-theme",
  "name": "My Theme",
  "description": "A cool theme",
  "icon": "Star",
  "author": "Your Name",
  "tags": ["minimal", "developer"],
  "config": {
    "$schema": "https://raw.githubusercontent.com/JanDeDobbeleer/oh-my-posh/main/themes/schema.json",
    "version": 2,
    "blocks": [...]
  }
}
```

### After (New Format)

**Config File** (`my-theme.json`): Contains **ONLY** the Oh My Posh configuration
```json
{
  "$schema": "https://raw.githubusercontent.com/JanDeDobbeleer/oh-my-posh/main/themes/schema.json",
  "version": 3,
  "blocks": [...]
}
```

**Manifest File** (`manifest.json`): Contains all metadata
```json
{
  "version": "1.0.0",
  "lastUpdated": "2025-12-30",
  "configs": [
    {
      "id": "my-theme",
      "name": "My Theme",
      "description": "A cool theme",
      "icon": "misc-star",
      "author": "Your Name",
      "tags": ["minimal", "developer"],
      "file": "my-theme.json"
    }
  ]
}
```

## Why This Change?

1. **Cleaner Separation**: Config files are now pure Oh My Posh configurations that can be used directly
2. **Better Organization**: Metadata is centralized in manifest files
3. **Easier Maintenance**: Updating metadata doesn't require editing the config structure
4. **Direct Compatibility**: Config files can be directly imported/exported to/from Oh My Posh

## Migration Steps

### Step 1: Extract the Config

From your old config file, take only the content inside the `config` property:

```json
// OLD: my-theme.json
{
  "id": "my-theme",
  "name": "My Theme",
  // ... other metadata
  "config": {
    // THIS PART ONLY ↓
    "$schema": "...",
    "version": 2,
    "blocks": [...]
  }
}
```

### Step 2: Update Config File

Replace the entire file content with just the config:

```json
// NEW: my-theme.json
{
  "$schema": "https://raw.githubusercontent.com/JanDeDobbeleer/oh-my-posh/main/themes/schema.json",
  "version": 3,
  "blocks": [...]
}
```

### Step 3: Update Manifest

Add or update the entry in `manifest.json`:

```json
{
  "version": "1.0.0",
  "lastUpdated": "2025-12-30",
  "configs": [
    {
      "id": "my-theme",
      "name": "My Theme",
      "description": "A cool theme",
      "icon": "misc-star",
      "author": "Your Name",
      "tags": ["minimal", "developer"],
      "file": "my-theme.json"
    }
  ]
}
```

### Step 4: Validate

Run the validation script to ensure everything is correct:

```bash
npm run validate
```

## Automated Migration Script

If you have multiple config files to migrate, you can use this Node.js script:

```javascript
const fs = require('fs');
const path = require('path');

function migrateConfig(filePath) {
  const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  
  // Extract metadata for manifest
  const metadata = {
    id: content.id,
    name: content.name,
    description: content.description,
    icon: content.icon,
    author: content.author,
    tags: content.tags,
    file: path.basename(filePath)
  };
  
  // Extract pure config
  const config = content.config;
  
  // Write new config file
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2));
  
  return metadata;
}

// Usage:
// const metadata = migrateConfig('./my-theme.json');
// Then add metadata to manifest.json manually or programmatically
```

## Validation

After migration, your config files should:

- ✅ Start with `$schema` field
- ✅ Contain `blocks` array with segments
- ✅ NOT contain `id`, `name`, `description`, `author`, or `tags` fields
- ✅ Be valid JSON
- ✅ Match the Oh My Posh schema

Run validation:
```bash
npm run validate
```

## Troubleshooting

### Error: "missing required Oh My Posh config field"
Your config file is missing essential Oh My Posh fields. Make sure it includes `$schema` and `blocks`.

### Error: "unexpected field in config"
If you see warnings about `id`, `name`, etc., these fields need to be moved to `manifest.json`.

### Error: "file referenced in manifest but not found"
Make sure the `file` field in your manifest entry exactly matches your config filename.

## Need Help?

- Check [CONTRIBUTING.md](../CONTRIBUTING.md) for the latest structure
- Review [examples in the samples folder](../public/configs/samples/)
- Open a [GitHub Discussion](https://github.com/jamesmontemagno/ohmyposh-configurator/discussions) if you need assistance

## Summary

The new structure provides cleaner separation between configuration and metadata:

- **Config files** = Pure Oh My Posh configuration (ready to use anywhere)
- **Manifest files** = Metadata for the configurator UI

This makes configs more portable and easier to manage! 🎨✨
