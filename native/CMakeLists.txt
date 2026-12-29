# SiK.os natif : application Windows (JUCE, C++). Étape 1 : banc d'essai audio (ASIO, WASAPI).
cmake_minimum_required(VERSION 3.22)
project(SiKosNatif VERSION 0.1.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
# Windows : bibliothèque C++ intégrée au .exe (rien d'autre à installer chez l'utilisateur)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

include(FetchContent)
FetchContent_Declare(JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 8.0.15
  GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(JUCE)

# Dossier du SDK ASIO de Steinberg (facultatif : sans lui, seulement Windows Audio / WASAPI)
set(SIKOS_ASIO_SDK "" CACHE PATH "Dossier du SDK ASIO (contient common/iasiodrv.h)")

juce_add_gui_app(SiKosNatif
  PRODUCT_NAME "SiKos"
  COMPANY_NAME "SiKos"
  VERSION 0.1.0
  ICON_BIG ${CMAKE_CURRENT_SOURCE_DIR}/../public/pwa-512.png)

juce_generate_juce_header(SiKosNatif)
target_sources(SiKosNatif PRIVATE src/Main.cpp)

set(SIKOS_HAS_ASIO 0)
if(WIN32 AND SIKOS_ASIO_SDK AND EXISTS "${SIKOS_ASIO_SDK}/common/iasiodrv.h")
  set(SIKOS_HAS_ASIO 1)
  target_include_directories(SiKosNatif PRIVATE "${SIKOS_ASIO_SDK}/common")
endif()
message(STATUS "SiK.os : ASIO = ${SIKOS_HAS_ASIO}")

target_compile_definitions(SiKosNatif PRIVATE
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
  JUCE_ASIO=${SIKOS_HAS_ASIO}
  JUCE_WASAPI=1
  JUCE_DIRECTSOUND=0
  JUCE_DISPLAY_SPLASH_SCREEN=0
  JUCE_APPLICATION_NAME_STRING="$<TARGET_PROPERTY:SiKosNatif,JUCE_PRODUCT_NAME>"
  JUCE_APPLICATION_VERSION_STRING="$<TARGET_PROPERTY:SiKosNatif,JUCE_VERSION>")

target_link_libraries(SiKosNatif
  PRIVATE juce::juce_audio_utils juce::juce_audio_devices juce::juce_gui_extra
  PUBLIC juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)
