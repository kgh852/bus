# 0003 Map background from OpenFreeMap

## Context

The page needs a street map with Korean names, on a public site, without a budget.

## Options

| Option | For | Against |
|---|---|---|
| OpenStreetMap's own tile server | Well known | Its policy asks sites with traffic to go elsewhere; raster images with fixed labels |
| OpenFreeMap | Terms allow public and commercial sites, no key and no request limit | No guarantee that it stays up |
| Kakao or Naver Maps | Best local detail | Key and quota per site; harder to draw 600 moving buses |
| Our own tiles in the cluster | Independent | Storage, updates and traffic to run ourselves |

## Decision

OpenFreeMap, style `positron`: pale, so the buses stand out. The page replaces its labels with
`name:ko`. The Content-Security-Policy allows no other outside address.

## Costs

- When it is down, or takes over 5 seconds, the buses move over an empty background.
- It sees the address of every visitor and which part of the map they look at.

## Revisit when

- The background is missing often: serve our own tiles.
