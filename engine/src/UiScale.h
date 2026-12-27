#pragma once

#include <algorithm>
#include <cmath>

namespace epiktone
{

constexpr int uiWidth = 1180, uiHeight = 760;
constexpr double minUiScale = 0.7, maxUiScale = 1.5;

// The wanted scale, or the largest whole percent that fits a screen area next to
// the window's own frame. Below the lower limit the interface is unreadable.
inline double fitUiScale(double wanted, double areaWidth, double areaHeight, double frameWidth, double frameHeight)
{
    const auto room = std::min((areaWidth - frameWidth) / uiWidth, (areaHeight - frameHeight) / uiHeight);
    const auto fit = std::floor(room * 100.0 + 1.e-6) / 100.0;
    return std::clamp(std::min(wanted, fit), minUiScale, maxUiScale);
}

}
