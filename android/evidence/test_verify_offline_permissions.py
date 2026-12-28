import unittest
from verify_offline_permissions import verify_report

class PermissionReportTests(unittest.TestCase):
    def test_expected_package_only(self):
        verify_report("package: company.hometrades.swarmcompanion\n")
        verify_report("  package: company.hometrades.swarmcompanion\r\n\r\n")

    def test_fail_closed(self):
        header = "package: company.hometrades.swarmcompanion\n"
        for report in (
            "", "   ", "package: other.app\n", "package: company.hometrades.swarmcompanion.fake",
            header + "uses-permission: name='android.permission.INTERNET'\n",
            header + "  uses-permission-sdk-23: name='android.permission.CAMERA'\n",
            header + "permission: name='example.custom'\n",
            header + "unexpected report format\n",
            header + header,
        ):
            with self.subTest(report=report), self.assertRaises(ValueError):
                verify_report(report)

if __name__ == "__main__":
    unittest.main()
