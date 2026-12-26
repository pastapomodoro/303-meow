cmake_minimum_required(VERSION 3.22)

# Su Apple Silicon l'host carica solo plug-in della propria architettura, quindi
# servono entrambe. Va impostato prima di project().
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "Architetture macOS")
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Versione minima di macOS")

project(AcidLab VERSION 1.1.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(ACIDLAB_INSTALL "Copia il plugin nelle cartelle di sistema dopo la build" ON)
option(ACIDLAB_TESTS   "Compila i test" ON)

include(FetchContent)
FetchContent_Declare(JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG        8.0.6
    GIT_SHALLOW    TRUE)
FetchContent_MakeAvailable(JUCE)

# I codici restano quelli delle versioni precedenti: cambiarli farebbe sparire
# il plugin dalle sessioni gia' salvate.
juce_add_plugin(AcidLab
    COMPANY_NAME              "Eugenio Bellini"
    BUNDLE_ID                 "com.eugeniobellini.acidlab"
    PLUGIN_MANUFACTURER_CODE  Manu
    PLUGIN_CODE               Tb03
    PRODUCT_NAME              "AcidLab"
    FORMATS                   VST3 AU Standalone
    IS_SYNTH                  TRUE
    NEEDS_MIDI_INPUT          TRUE
    NEEDS_WEBVIEW2            TRUE
    VST3_CATEGORIES           Instrument Synth
    VST3_AUTO_MANIFEST        FALSE   # moduleinfo.json e' facoltativo e JUCE 8.0.6 lo scrive non valido
    AU_MAIN_TYPE              kAudioUnitType_MusicDevice
    ICON_BIG                  "${CMAKE_CURRENT_SOURCE_DIR}/web/assets/icons/icon-1024.png"
    COPY_PLUGIN_AFTER_BUILD   ${ACIDLAB_INSTALL})

target_sources(AcidLab PRIVATE
    Source/PluginProcessor.cpp
    Source/PluginEditor.cpp
    Source/Sequencer/Pattern.cpp
    Source/Sequencer/StepSequencer.cpp
    Source/Synth/Envelope.cpp
    Source/Synth/TB303Engine.cpp
    Source/Synth/VCF.cpp
    Source/Synth/VCO.cpp)

# La UI: tutta la pagina web, tranne cio' che serve solo al browser.
file(GLOB_RECURSE ACIDLAB_WEB CONFIGURE_DEPENDS
    web/*.html web/*.css web/*.js web/*.webp web/*.png web/*.svg web/*.woff2)
list(FILTER ACIDLAB_WEB EXCLUDE REGEX "/web/assets/icons/")
juce_add_binary_data(AcidLabWeb SOURCES ${ACIDLAB_WEB})
set_target_properties(AcidLabWeb PROPERTIES POSITION_INDEPENDENT_CODE ON)

target_compile_definitions(AcidLab PUBLIC
    JUCE_WEB_BROWSER=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_DISPLAY_SPLASH_SCREEN=0)

target_link_libraries(AcidLab
    PRIVATE
        AcidLabWeb
        juce::juce_audio_utils
        juce::juce_dsp
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags)

if(ACIDLAB_TESTS)
    enable_testing()
    add_subdirectory(tests)
endif()
