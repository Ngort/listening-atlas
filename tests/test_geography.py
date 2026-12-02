import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from geography import country_paths


class OriginHierarchy(unittest.TestCase):
    def test_country_and_territory_partition(self):
        paths = country_paths()  # Also rejects duplicate countries or subregion names.
        self.assertEqual(len(paths), 250)
        self.assertTrue(all(len(code) == 2 and code.isalpha() and code.isupper() for code in paths))

    def test_argentina_and_brazil_roll_up_through_south_america(self):
        paths = country_paths()
        for code, subregion in {"AR": "South America", "BR": "South America", "JM": "Caribbean", "MX": "Central America"}.items():
            self.assertEqual(paths[code], {"region": "Latin America and the Caribbean", "subregion": subregion})

    def test_transcontinental_cases_have_one_parent(self):
        paths = country_paths()
        self.assertEqual(paths["EG"], {"region": "Africa", "subregion": "Northern Africa"})
        self.assertEqual(paths["TR"], {"region": "Asia", "subregion": "Middle East"})
        self.assertEqual(paths["RU"], {"region": "Europe", "subregion": "Eastern Europe"})


if __name__ == "__main__":
    unittest.main()
