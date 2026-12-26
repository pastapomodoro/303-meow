juce_add_console_app(AcidLabTests PRODUCT_NAME "AcidLabTests" NEEDS_WEBVIEW2 TRUE)

target_sources(AcidLabTests PRIVATE
    Main.cpp
    EngineTests.cpp
    SequencerTests.cpp
    ProcessorTests.cpp
    EditorTests.cpp)

# Si collega al codice condiviso del plugin: si prova quello che si distribuisce.
target_include_directories(AcidLabTests PRIVATE
    "${CMAKE_SOURCE_DIR}/Source"
    $<TARGET_PROPERTY:AcidLab,INCLUDE_DIRECTORIES>)
target_link_libraries(AcidLabTests PRIVATE AcidLab AcidLabWeb)

add_test(NAME dsp    COMMAND AcidLabTests dsp)
add_test(NAME editor COMMAND AcidLabTests editor)

find_program(NODE_EXECUTABLE node)
if(NODE_EXECUTABLE)
    add_test(NAME presets COMMAND ${NODE_EXECUTABLE} "${CMAKE_SOURCE_DIR}/scripts/generate-presets.mjs" --check)
    add_test(NAME parity  COMMAND ${NODE_EXECUTABLE} "${CMAKE_CURRENT_SOURCE_DIR}/parity.mjs" $<TARGET_FILE:AcidLabTests>)
endif()

set_tests_properties(dsp editor PROPERTIES TIMEOUT 120)
